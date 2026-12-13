// CIV-5482: people within a 10-minute walk of stops with weekday service every 15 minutes or better across 07:00-19:00,
// fall-2019 service against today's, on today's population and today's walking network. One state or province per run.
//
// Terms come from pop-2019-terms.mjs (the walk, the 15, the window, the rule), never typed here. The route test is the
// coverage study's window-frequent rule (coverage.mjs qualifyingRows: the map's own filter on the 07:00-19:00 window,
// a branched route read by its trunk, trunk-only routes counting only their trunk stops). The earlier coverage study
// counted from 6 AM, so its figures differ. Read-only: local files and Atlas's published files in, counts out.
//
//   node src/pop-2019.mjs --area California --agencies bigbluebus,lacmta --population blocks.zip --pbf ca.osm.pbf \
//     --y2019 <dir with <slug>/<slug>.json and <slug>-stops-meta.json> --out <dir> [--now <dir, same layout>]
//
// Writes <out>/pop-2019.json: per agency (people near its own stops) and for the area (all its agencies' stops
// together, routes never added up), 2019 and now. Counts only: no per-route figures.
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { DEFAULT_ATLAS_BASE_URL, atlasJson, graph, loadMapCode, nearest, qualifyingRows } from './coverage.mjs';
import { boundedDistances, pointGrid } from './grid.mjs';
import { PRUID, caBlockPoints, usBlockPoints } from './population.mjs';
import { loadPop2019Terms } from './pop-2019-terms.mjs';

const run = promisify(execFile);
const arg = name => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const [area, populationZip, pbf, y2019, nowDir] = ['area', 'population', 'pbf', 'y2019', 'now'].map(arg);
const slugs = (arg('agencies') ?? '').split(',').filter(Boolean);
const out = resolve(arg('out') ?? 'output/pop-2019');
const baseUrl = arg('base-url') ?? DEFAULT_ATLAS_BASE_URL;
const osmium = arg('osmium') ?? 'osmium';
if (!area || !populationZip || !pbf || !y2019 || !slugs.length) throw new Error('needs --area, --agencies, --population, --pbf and --y2019');

const terms = await loadPop2019Terms();
await loadMapCode();
const readJson = async p => JSON.parse(await readFile(p, 'utf8'));

/** One snapshot's qualifying stops (window-frequent at every 15), with counts for provenance. */
function qualifying(routes, meta) {
  const byId = new Map((meta.stops ?? []).map(st => [String(st.id), st]));
  const { rows, stopsFor, diagnostics } = qualifyingRows(routes.features, terms.frequentMinutes, terms.rule);
  const ids = new Set(rows.flatMap(stopsFor));
  const stops = [...ids].map(id => byId.get(id)).filter(st => st && Number.isFinite(Number(st.lon)) && Number.isFinite(Number(st.lat))).map(st => [Number(st.lon), Number(st.lat)]);
  const key = f => f.properties.routeShortName ?? f.properties.routeId;
  return {
    stops,
    counts: { weekdayRoutes: new Set(routes.features.filter(f => f.properties?.day === 'Weekday').map(key)).size, routesAt15: new Set(rows.map(key)).size, stopsAt15: stops.length, rowsWithWindowValue: diagnostics?.rowsWithWindowValue ?? null },
  };
}

const agencies = [];
for (const slug of slugs) {
  const then = qualifying(await readJson(resolve(y2019, slug, `${slug}.json`)), await readJson(resolve(y2019, slug, `${slug}-stops-meta.json`)));
  const nowFiles = nowDir
    ? [await readJson(resolve(nowDir, slug, `${slug}.json`)), await readJson(resolve(nowDir, slug, `${slug}-stops-meta.json`))]
    : await Promise.all([atlasJson(`atlas/${slug}.json`, baseUrl), atlasJson(`atlas/${slug}-stops-meta.json`, baseUrl)]);
  const source = await readJson(resolve(y2019, slug, `${slug}.source.json`)).catch(() => null);
  agencies.push({ slug, source, snapshots: { 2019: then, now: qualifying(...nowFiles) } });
}

// People: today's census blocks, the one population for both years.
const population = PRUID[area] ? await caBlockPoints(populationZip, area) : { level: 'block (2020)', points: await usBlockPoints(populationZip, area) };

// Walking network: run-grid-area.mjs's filter (OSM highway ways minus motorways, ramps, unbuilt ways and foot=no),
// clipped to every qualifying stop of either year plus the walk.
await mkdir(out, { recursive: true });
const allStops = agencies.flatMap(a => [...a.snapshots[2019].stops, ...a.snapshots.now.stops]);
const result = { generatedAt: new Date().toISOString(), area, definition: terms, agencies: [], area_total: null };
if (allStops.length) {
  const pad = terms.walkMetres / 111_000 / Math.cos(Math.max(...allStops.map(s => Math.abs(s[1]))) * Math.PI / 180) + 0.01;
  const b = allStops.reduce((x, s) => [Math.min(x[0], s[0]), Math.min(x[1], s[1]), Math.max(x[2], s[0]), Math.max(x[3], s[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const box = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  const clip = box.map(n => n.toFixed(5)).join(',');
  const f = name => resolve(out, name);
  await run(osmium, ['extract', '-b', clip, resolve(pbf), '-o', f('box.osm.pbf'), '--overwrite']);
  await run(osmium, ['tags-filter', f('box.osm.pbf'), 'w/highway', '-o', f('ways.osm.pbf'), '--overwrite']);
  await run(osmium, ['tags-filter', '-i', f('ways.osm.pbf'), 'w/highway=motorway,motorway_link,construction,proposed', 'w/foot=no', '-o', f('walk.osm.pbf'), '--overwrite']);
  await run(osmium, ['export', f('walk.osm.pbf'), '-f', 'geojsonseq', '-o', f('walk.geojsonseq'), '--overwrite']);
  const features = [];
  for await (const line of createInterface({ input: createReadStream(f('walk.geojsonseq')), crlfDelay: Infinity })) {
    const t = line.replace(/^\x1e/, '').trim(); if (!t) continue;
    let feat; try { feat = JSON.parse(t); } catch { continue; }
    if (feat?.geometry?.type === 'LineString') features.push({ type: 'Feature', geometry: feat.geometry });
  }
  const g = graph({ type: 'FeatureCollection', features });
  const pts = population.points.filter(p => p.point[0] >= box[0] && p.point[0] <= box[2] && p.point[1] >= box[1] && p.point[1] <= box[3]);
  const snaps = new Map();
  const dist = new Float64Array(g.nodes.length).fill(Infinity);
  // The Pop Study's distance: each stop snapped to its nearest street node, a walk on streets, plus the block point's
  // straight bit to its own nearest node.
  const covered = stops => {
    if (!stops.length) return { people: 0, blocks: 0 };
    const near = pointGrid(stops);
    const touched = boundedDistances(g, stops.map(s => nearest(g, s)).filter(Boolean).map(n => [n.id, n.metres]), terms.walkMetres, dist);
    let people = 0, blocks = 0;
    for (const p of pts) {
      if (!near.near(p.point, terms.walkMetres).length) continue;
      const snap = snaps.get(p.id) ?? snaps.set(p.id, nearest(g, p.point)).get(p.id);
      if (snap && dist[snap.id] + snap.metres <= terms.walkMetres) { people += p.population; blocks++; }
    }
    for (const id of touched) dist[id] = Infinity;
    return { people, blocks };
  };
  for (const a of agencies) {
    result.agencies.push({ slug: a.slug, source: a.source, 2019: { ...a.snapshots[2019].counts, ...covered(a.snapshots[2019].stops) }, now: { ...a.snapshots.now.counts, ...covered(a.snapshots.now.stops) } });
  }
  result.area_total = { 2019: covered(agencies.flatMap(a => a.snapshots[2019].stops)), now: covered(agencies.flatMap(a => a.snapshots.now.stops)) };
  result.network = { source: pbf.split('/').pop(), clipBox: clip, nodes: g.nodes.length, edges: g.edges };
  result.population = { level: population.level, blocksInClip: pts.length, peopleInClip: pts.reduce((s, p) => s + p.population, 0) };
} else {
  for (const a of agencies) result.agencies.push({ slug: a.slug, source: a.source, 2019: { ...a.snapshots[2019].counts, people: 0, blocks: 0 }, now: { ...a.snapshots.now.counts, people: 0, blocks: 0 } });
  result.area_total = { 2019: { people: 0, blocks: 0 }, now: { people: 0, blocks: 0 } };
}
result.population = {
  ...result.population,
  source: PRUID[area] ? `Statistics Canada 2021 Census, GeoSuite 92-150-X${population.level === 'dissemination block' ? ' and the 2021 block layer\'s representative points' : ''} (Open Government Licence - Canada)` : 'US Census 2020, TIGER/Line TABBLOCK20 (public domain)',
  areaPeople: population.points.reduce((s, p) => s + p.population, 0),
};
await writeFile(resolve(out, 'pop-2019.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ area, agencies: result.agencies.map(a => ({ slug: a.slug, people2019: a[2019].people, peopleNow: a.now.people })), total: result.area_total }, null, 2));
