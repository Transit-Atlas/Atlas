/**
 * CIV-7307: one side of card-compare --timetable, run from its own checkout so it reads with that checkout's card code.
 *
 *   tsx claimSide.ts <data dir> <out dir> <recompute 0|1> <slug>...
 * Writes <out dir>/<slug>.claims.json.gz.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AgencyStopEdges } from '../../../shared/stopEdges';
import { claimLines } from './claimLines';

const [dataDir, outDir, recompute, ...slugs] = process.argv.slice(2);
if (!slugs.length) throw new Error('Usage: claimSide.ts <data dir> <out dir> <recompute 0|1> <slug>...');
const read = <T>(file: string): T | null => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : null);
mkdirSync(outDir, { recursive: true });
for (const slug of slugs) {
  const collection = read<GeoJSON.FeatureCollection>(join(dataDir, `${slug}.json`))!;
  const claims = await claimLines(slug, collection, read<AgencyStopEdges>(join(dataDir, `${slug}-stop-edges.json`)), recompute === '1');
  writeFileSync(join(outDir, `${slug}.claims.json.gz`), gzipSync(JSON.stringify(claims)));
}
