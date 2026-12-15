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
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { splitPaths, type SplitManifest } from '../shared/mcpSplitStore';
import { cachedReleaseId, diskStore } from './diskStore';
import { agencyFiles, historyFiles, rankFiles, slimCatalog } from './splitBuild';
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
// #1693: an agency whose terms bar serving its data to other tools gets no files here (its catalog entry stays, so the
// hosted server can say why it can't answer). The release build runs as "public"; the local server runs it as the Mac for agencies the split lacks (CIV-5875).
const index = (await store.index())?.filter(a => mayRedistribute(a.slug)) ?? null;
if (index) for (const [path, value] of rankFiles(index)) put(path, value);
const history = (await store.allHistory())?.filter(a => mayRedistribute(a.slug)) ?? null;
if (history) for (const [path, value] of historyFiles(history)) put(path, value);

// CIV-3289: each agency's place points for list_agencies near, made while its route file is loaded.
const places: Record<string, Array<[number, number]>> = {};
for (const [i, a] of agencies.entries()) {
  for (const [path, value] of await agencyFiles(a)) put(path, value);
  if (mayRedistribute(a.slug)) {
    const points = await data.agencyPlacesOf(a.slug);
    if (points.length) places[a.slug] = points;
  }
  data.forget(a.slug);
  if ((i + 1) % 25 === 0 || i + 1 === agencies.length) console.error(`${i + 1}/${agencies.length}`);
}
put(splitPaths.places, places);
const manifest: SplitManifest = { releaseId: process.env.ATLAS_MCP_RELEASE ?? cachedReleaseId() ?? 'local', builtAt: new Date().toISOString(), // A check build of a few agencies can still list every agency (ATLAS_SPLIT_MANIFEST_ALL=1), so list_agencies answers as the full release does.
  agencies: (process.env.ATLAS_SPLIT_MANIFEST_ALL ? have : agencies).map(a => a.slug) };
put(splitPaths.manifest, manifest);
console.error(`Wrote ${out}`);
