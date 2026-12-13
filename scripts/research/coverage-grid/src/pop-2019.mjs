// CIV-5482 prototype: people within the Pop Study's 10-minute walk of stops with sustained weekday service every 15
// minutes or better, one agency, two service snapshots (e.g. fall 2019 against today), on one population (today's).
//
// Nothing here is typed in: the walk comes from the Pop Study's own report code (Atlas-Population src/coverage.mjs,
// calculateReport's defaults, read by calling it on empty inputs), the 15 from shared/rules/frequency.ts, and the route
// test is the coverage study's map-filter-trunk rule (the map's filter on weekdays in AM peak, midday and PM peak, a
// branched route read by its trunk; coverage.mjs qualifyingRows). Read-only: local files in, JSON out.
//
//   node src/pop-2019.mjs --pop-study <Atlas-Population>/src/coverage.mjs --area California \
//     --population tl_2020_06_tabblock20.zip --pbf socal-latest.osm.pbf --out <dir> \
//     --snapshot 2019=<routes.json>,<stops-meta.json> --snapshot now=<routes.json>,<stops-meta.json> [--rule map-filter-trunk]
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { RULES, graph, loadMapCode, nearest, qualifyingRows } from './coverage.mjs';
import { boundedDistances, pointGrid } from './grid.mjs';
import { usBlockPoints } from './population.mjs';

const run = promisify(execFile);
const args = process.argv.slice(2);
const arg = name => { const i = args.indexOf(`--${name}`); return i === -1 ? undefined : args[i + 1]; };
const all = name => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const [popStudy, area, populationZip, pbf] = ['pop-study', 'area', 'population', 'pbf'].map(arg);
const out = resolve(arg('out') ?? 'output/pop-2019');
const rules = (arg('rule') ?? 'map-filter-trunk').split(',');
const snapshots = all('snapshot').map(s => { const [label, files] = s.split('='); const [routes, stops] = files.split(','); return { label, routes, stops }; });
if (!popStudy || !area || !populationZip || !pbf || !snapshots.length) throw new Error('needs --pop-study, --area, --population, --pbf and at least one --snapshot');
for (const r of rules) if (!RULES.includes(r)) throw new Error(`--rule must be among ${RULES.join(', ')}`);

// The Pop Study's walk: its own report function's defaults (walkMinutes x walkingSpeedMps), read, not retyped.
const { calculateReport } = await import(pathToFileURL(resolve(popStudy)).href);
const def = calculateReport({ agencies: [], coverage: [], population: [], metroBoundaries: [], network: { type: 'FeatureCollection', features: [] } }).definition;
const walkM = def.walkMinutes * 60 * def.walkingSpeedMps;
const { tsImport } = await import('tsx/esm/api');
const { FREQUENT_MINUTES } = await tsImport(new URL('../../../../shared/rules/frequency.ts', import.meta.url).href, import.meta.url);
await loadMapCode();

// Each snapshot's qualifying stops, per rule.
const readJson = async p => JSON.parse(await readFile(p, 'utf8'));
const sets = [];
for (const s of snapshots) {
  const [routes, meta] = [await readJson(s.routes), await readJson(s.stops)];
  const byId = new Map((meta.stops ?? []).map(st => [String(st.id), st]));
  for (const rule of rules) {
    const { rows, stopsFor, diagnostics } = qualifyingRows(routes.features, FREQUENT_MINUTES, rule);
    const ids = new Set(rows.flatMap(stopsFor));
    const stops = [...ids].map(id => byId.get(id)).filter(st => st && Number.isFinite(Number(st.lon)) && Number.isFinite(Number(st.lat))).map(st => ({ id: String(st.id), lon: Number(st.lon), lat: Number(st.lat) }));
    const routeNames = [...new Set(rows.map(f => f.properties.routeShortName ?? f.properties.routeId))].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
    const weekdayRoutes = new Set(routes.features.filter(f => f.properties?.day === 'Weekday').map(f => f.properties.routeShortName ?? f.properties.routeId));
    sets.push({ label: s.label, rule, routes: routeNames, weekdayRouteCount: weekdayRoutes.size, stopIdsWithServingRoute: ids.size, stops, diagnostics, referenceDate: routes.referenceDate ?? routes.metadata?.referenceDate ?? null });
  }
}

// People: today's census blocks (the one population for every snapshot).
const population = { level: 'block (2020)', points: await usBlockPoints(populationZip, area) };

// Walking network: as run-grid-area.mjs (OSM highway ways minus motorways, ramps, unbuilt ways and foot=no), clipped to
// every snapshot's stops plus the walk.
await mkdir(out, { recursive: true });
const allStops = sets.flatMap(s => s.stops);
const pad = walkM / 111_000 + 0.01;
const sbox = allStops.reduce((b, s) => [Math.min(b[0], s.lon), Math.min(b[1], s.lat), Math.max(b[2], s.lon), Math.max(b[3], s.lat)], [Infinity, Infinity, -Infinity, -Infinity]);
const clip = [sbox[0] - pad, sbox[1] - pad, sbox[2] + pad, sbox[3] + pad].map(n => n.toFixed(5)).join(',');
const ways = resolve(out, 'walk-ways.osm.pbf'), walk = resolve(out, 'walk.osm.pbf'), clipped = resolve(out, 'walk-clipped.osm.pbf'), seq = resolve(out, 'walk.geojsonseq');
const have = async f => stat(f).then(() => true, () => false);
const osmium = arg('osmium') ?? 'osmium';
await run(osmium, ['extract', '-b', clip, resolve(pbf), '-o', ways + '.box.pbf', '--overwrite']);
await run(osmium, ['tags-filter', ways + '.box.pbf', 'w/highway', '-o', ways, '--overwrite']);
await run(osmium, ['tags-filter', '-i', ways, 'w/highway=motorway,motorway_link,construction,proposed', 'w/foot=no', '-o', walk, '--overwrite']);
await run(osmium, ['extract', '-b', clip, walk, '-o', clipped, '--overwrite']);
await run(osmium, ['export', clipped, '-f', 'geojsonseq', '-o', seq, '--overwrite']);
const features = [];
for await (const line of createInterface({ input: createReadStream(seq), crlfDelay: Infinity })) {
  const t = line.replace(/^\x1e/, '').trim(); if (!t) continue;
  let f; try { f = JSON.parse(t); } catch { continue; }
  if (f?.geometry?.type === 'LineString') features.push({ type: 'Feature', geometry: f.geometry });
}
const g = graph({ type: 'FeatureCollection', features });
void have;

// Coverage per snapshot and rule: walking distance from the nearest qualifying stop, the Pop Study's way (stop snapped to
// its nearest street node, walk along streets, plus the block point's straight bit to its own nearest node).
const box = clip.split(',').map(Number);
const pts = population.points.filter(p => p.point[0] >= box[0] && p.point[0] <= box[2] && p.point[1] >= box[1] && p.point[1] <= box[3]);
const pointSnaps = new Map();
const dist = new Float64Array(g.nodes.length).fill(Infinity);
const results = sets.map(s => {
  const grid = pointGrid(s.stops.map(st => [st.lon, st.lat]));
  const candidates = pts.filter(p => grid.near(p.point, walkM).length);
  const sources = s.stops.map(st => nearest(g, [st.lon, st.lat])).filter(Boolean).map(n => [n.id, n.metres]);
  const touched = boundedDistances(g, sources, walkM, dist);
  let people = 0, blocks = 0, straightLine = 0;
  for (const p of candidates) {
    straightLine += p.population;
    const snap = pointSnaps.get(p.id) ?? pointSnaps.set(p.id, nearest(g, p.point)).get(p.id);
    if (snap && dist[snap.id] + snap.metres <= walkM) { people += p.population; blocks++; }
  }
  for (const id of touched) dist[id] = Infinity;
  const { stops, ...rest } = s;
  return { ...rest, stops: stops.length, people, blocks, peopleWithinStraightLine: straightLine };
});

const report = {
  generatedAt: new Date().toISOString(),
  definition: { walkMinutes: def.walkMinutes, walkingSpeedMps: def.walkingSpeedMps, walkMetres: walkM, walkSource: 'Atlas-Population src/coverage.mjs calculateReport defaults', frequentMinutes: FREQUENT_MINUTES, day: 'Weekday', rules },
  population: { level: population.level, source: 'US Census 2020, TIGER/Line TABBLOCK20 (public domain)', area, blocksInClip: pts.length, peopleInClip: pts.reduce((a, p) => a + p.population, 0) },
  network: { source: pbf.split('/').pop(), clipBox: clip, nodes: g.nodes.length, edges: g.edges },
  results,
};
await writeFile(resolve(out, 'pop-2019.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
