/**
 * CIV-6984: one side of card-compare, run from its own checkout so it reads with that checkout's code.
 *
 *   tsx side.ts <data dir> <out dir> <kind,kind> <slug>...
 * Writes <out dir>/<slug>.jsonl.gz, one [kind, key, value] per line.
 */
import '../../../shared/count-reads.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AgencyStopEdges } from '../../../shared/stopEdges';
import { appOutputs } from './appOutputs';
import type { Kind, Line } from './diffOutputs';
import { mcpOutputs } from './mcpOutputs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const [dataDir, outDir, kindList, ...slugs] = process.argv.slice(2);
if (!slugs.length) throw new Error('Usage: side.ts <data dir> <out dir> <kinds> <slug>...');
const kinds = new Set(kindList.split(',') as Kind[]);
const index = join(ROOT, 'public/data/index.json');
// A base checkout made by hand has no built agency index; the data folder carries the one the run was started with.
const agencies = JSON.parse(readFileSync(existsSync(index) ? index : join(dataDir, 'index.json'), 'utf8')).agencies;
const read = <T>(file: string): T | null => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : null);
mkdirSync(outDir, { recursive: true });

const mcp = kinds.has('mcp') ? await mcpOutputs(slugs, dataDir, join(outDir, 'mcp-work')) : new Map<string, Line[]>();
for (const slug of slugs) {
  const collection = read<GeoJSON.FeatureCollection>(join(dataDir, `${slug}.json`))!;
  const edges = read<AgencyStopEdges>(join(dataDir, `${slug}-stop-edges.json`));
  const lines = [...await appOutputs(slug, collection, edges, agencies, kinds), ...(mcp.get(slug) ?? [])];
  writeFileSync(join(outDir, `${slug}.jsonl.gz`), gzipSync(lines.map(l => JSON.stringify(l)).join('\n'), { level: 1 }));
}
