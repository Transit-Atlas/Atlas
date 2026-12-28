/**
 * CIV-6363: compares two dry-run folders of the hosted MCP's Live files (mcp/releaseLivePrivate.ts --dry-run): the build
 * that reused Studio's analysis and one that analysed every agency itself. Every file must match, leaving out only the
 * times each was made (generatedAt). Prints counts and the names of the fields that differ, never an agency, route or
 * figure (this repository is public, #1811). Exits 1 on any difference.
 *
 *   npx tsx scripts/ci/compare-live-dirs.ts <reused dir> <full dir>
 */
import '../../shared/count-reads.mjs';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { liveIndexPath } from '../../mcp/liveData';

const files = (dir: string): string[] => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });
const withoutTimes = (v: unknown): unknown => Array.isArray(v) ? v.map(withoutTimes)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'generatedAt').map(([k, x]) => [k, withoutTimes(x)])) : v;
/** The paths of the fields that differ, with array positions and map keys left out (they can name routes). */
function differingFields(a: unknown, b: unknown, path: string, out: Set<string>): void {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differingFields((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], /^[a-z][A-Za-z]*$/.test(k) ? `${path}.${k}` : `${path}.*`, out);
  } else out.add(path || '(file)');
}

const [reused, full] = process.argv.slice(2);
if (!reused || !full) throw new Error('give the two dry-run folders');
const rel = (dir: string) => new Set(files(dir).map(f => relative(dir, f)).filter(f => f !== liveIndexPath));
const a = rel(reused), b = rel(full);
let same = 0, differ = 0;
const fields = new Set<string>();
for (const f of a) {
  if (!b.has(f)) continue;
  const x = withoutTimes(JSON.parse(readFileSync(join(reused, f), 'utf8'))), y = withoutTimes(JSON.parse(readFileSync(join(full, f), 'utf8')));
  if (JSON.stringify(x) === JSON.stringify(y)) same++;
  else { differ++; differingFields(x, y, '', fields); }
}
const onlyReused = [...a].filter(f => !b.has(f)).length, onlyFull = [...b].filter(f => !a.has(f)).length;
const index = (dir: string) => JSON.stringify(withoutTimes(JSON.parse(readFileSync(join(dir, liveIndexPath), 'utf8'))));
const indexSame = index(reused) === index(full);
console.log(`MCP Live files: ${same} the same, ${differ} differ, ${onlyReused} only in the reused build, ${onlyFull} only in the full one; index ${indexSame ? 'the same' : 'differs'}.`);
if (fields.size) console.log(`Fields that differ: ${[...fields].sort().join(', ')}`);
process.exit(differ || onlyReused || onlyFull || !indexSame ? 1 : 0);
