/**
 * Builds the split MCP release files (CIV-1840) from the route files this Mac reads, into a LOCAL folder. It writes
 * nothing to R2: uploading the folder to the release's mcp/ prefix rides the next batched data rebuild.
 *
 *   ATLAS_ROOT=<checkout> nice -n 15 npx tsx mcp/splitRelease.ts <out dir> [slug ...]
 *
 * Summaries are made with the same functions route_frequency uses, rows are the map's normalised rows, so the hosted
 * tools answer as the local ones do (mcp/goldenRun.mjs checks it).
 */
import { mayRedistribute } from '../shared/rules/redistribution';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { packOrdinaryDays, type OrdinaryDaysFile } from '../shared/ordinaryDays';
import type { IndexedAgency, McpStoppedRoute, RouteSummary } from '../shared/mcpStore';
import { cachedReleaseId, diskStore } from './diskStore';
import { agencyFiles, historyFiles, indexEntryOf, rankFiles, slimCatalog } from './splitBuild';
import { indexAgency } from './localData';
console.log = (...args: unknown[]) => console.error(...args);
const data = await import('./atlasData');

const [out, ...only] = process.argv.slice(2);
if (!out) throw new Error('Usage: splitRelease.ts <out dir> [slug ...]');
const put = (path: string, value: unknown) => { const file = join(out, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };

const store = diskStore();
data.useStore(store);
const catalog = await store.catalog();
const meta = await store.meta();
const have = await data.availableAgencies();
// Agencies may be named by slug, short name or name. With names, only those are split (a check build).
const wanted = new Set<string>();
// #1806: a slug is that feed even where a parent agency shares it (exo, bustang); a name goes through the tools' lookup.
for (const q of only) { const a = have.find(x => x.slug === q) ?? await data.findAgency(q); if (!a) throw new Error(`No agency matching "${q}".`); wanted.add(a.slug); }
const agencies = have.filter(a => !wanted.size || wanted.has(a.slug));
console.error(`${agencies.length} agencies to split into ${out}`);

put(splitPaths.catalog, slimCatalog(catalog));
put(splitPaths.meta, Object.fromEntries(meta));
const history = (await store.allHistory())?.filter(a => mayRedistribute(a.slug)) ?? null;
if (history) for (const [path, value] of historyFiles(history)) put(path, value);

// CIV-3289: each agency's place points for list_agencies near, made while its route file is loaded.
const places: Record<string, Array<[number, number]>> = {};
// CIV-6292: every agency's routes out for a break, in one small file, so a route asked for with no agency finds them too.
const stopped: Record<string, McpStoppedRoute[]> = {};
// CIV-7293: the day types each line runs on in its file's ordinary weeks, so a holiday week's empty Saturday isn't read as every Saturday's.
const ordinary: OrdinaryDaysFile = {};
// CIV-7090: each route's last day, only for the agencies whose file lists most routes to a date.
const lastDays: Record<string, Record<string, string>> = {};
// Each split agency's ranking index entry, from the summaries just made for it (splitBuild indexEntryOf), so the
// ranking files need no second pass over every route file.
const entries = new Map<string, IndexedAgency>();
for (const [i, a] of agencies.entries()) {
  const files = await agencyFiles(a);
  for (const [path, value] of files) put(path, value);
  const made = new Map(files);
  const byDay: Partial<Record<DayType, RouteSummary[]>> = {};
  for (const d of DAY_TYPES) byDay[d] = (made.get(splitPaths.summary(a.slug, d)) as RouteSummary[] | undefined) ?? [];
  entries.set(a.slug, indexEntryOf(a, byDay, meta.get(a.slug)?.parentAgency ?? null));
  if (mayRedistribute(a.slug)) {
    const points = await data.agencyPlacesOf(a.slug);
    if (points.length) places[a.slug] = points;
    const out = (await store.stoppedRoutes?.(a.slug)) ?? [];
    if (out.length) stopped[a.slug] = out.map(({ routeId, shortName, longName, routeType, backOn }) => ({ routeId, shortName, longName, routeType, backOn }));
    const days = await store.ordinaryDays?.(a.slug);
    if (days) ordinary[a.slug] = packOrdinaryDays(days);
    const last = a.listingEndedOn ? await store.routeLastDays?.(a.slug) : null;
    if (last) lastDays[a.slug] = last;
  }
  data.forget(a.slug);
  if ((i + 1) % 25 === 0 || i + 1 === agencies.length) console.error(`${i + 1}/${agencies.length}`);
}
// Agencies this run did not split (a named-only check build) keep the index entry the separate index build makes
// for them, as the index file gave it before, in the same order.
const unsplit = have.filter(a => !entries.has(a.slug));
if (unsplit.length) console.error(`Ranking index entries for ${unsplit.length} agencies not split here`);
for (const a of unsplit) {
  entries.set(a.slug, await indexAgency(a, meta.get(a.slug)?.parentAgency ?? null));
  data.forget(a.slug);
}
// #1693: an agency whose terms bar serving its data to other tools gets no ranking files here (its catalog entry stays, so the hosted server can say why it can't answer).
for (const [path, value] of rankFiles(have.map(a => entries.get(a.slug)!).filter(a => mayRedistribute(a.slug)))) put(path, value);
put(splitPaths.places, places);
put(splitPaths.stoppedRoutes, stopped);
put(splitPaths.ordinaryDays, ordinary);
put(splitPaths.routeLastDays, lastDays);
const manifest: SplitManifest = { releaseId: process.env.ATLAS_MCP_RELEASE ?? cachedReleaseId() ?? 'local', builtAt: new Date().toISOString(), // A check build of a few agencies can still list every agency (ATLAS_SPLIT_MANIFEST_ALL=1), so list_agencies answers as the full release does.
  agencies: (process.env.ATLAS_SPLIT_MANIFEST_ALL ? have : agencies).map(a => a.slug) };
put(splitPaths.manifest, manifest);
console.error(`Wrote ${out}`);
