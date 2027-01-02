/**
 * CIV-7191: the dry-run comparison in parts. It read one agency at a time in one process, about 29 minutes of a test
 * rebuild. Now several processes each read their own agencies, and compare-dry-runs.ts puts the results together in the
 * same agency order as before, so the summary and the diffs file come out the same as from one process.
 * A part that fails, or an agency no part answered for, stops the comparison: it never reports fewer agencies quietly.
 */
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SideCounts } from './routeDayCounts.js';

/** What comparing one agency gives. D is compare-dry-runs' Diff. */
export interface AgencyCompared<D> {
  slug: string;
  diffs: D[];
  counts: { base: SideCounts; change: SideCounts };
  /** Sides whose file came unstamped and was stamped here (CIV-4240). */
  stamped: Array<'base' | 'change'>;
  stopCardRows: number;
  stopCardFailed: boolean;
  overlayFailed: boolean;
  /** Saved steady numbers this change's code removes or makes longer (CIV-7730). */
  overstated: string[];
}

/** Each part's agencies: the largest first, each to the part with the least to read so far. */
export function splitAgencies(sizes: ReadonlyMap<string, number>, parts: number): string[][] {
  const out = Array.from({ length: Math.max(1, Math.min(parts, sizes.size)) }, () => ({ total: 0, slugs: [] as string[] }));
  for (const [slug, size] of [...sizes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const least = out.reduce((x, y) => (y.total < x.total ? y : x));
    least.total += size;
    least.slugs.push(slug);
  }
  return out.map(p => p.slugs);
}

const packCounts = (c: SideCounts) => ({ routeDays: [...c.routeDays], history: [...c.history] });
const unpackCounts = (c: ReturnType<typeof packCounts>): SideCounts => ({ routeDays: new Map(c.routeDays), history: new Map(c.history) });

/** One agency's result as a line of JSON, and back. */
export const packAgency = <D>(r: AgencyCompared<D>): string => JSON.stringify({ ...r, counts: { base: packCounts(r.counts.base), change: packCounts(r.counts.change) } });
export function unpackAgency<D>(line: string): AgencyCompared<D> {
  const r = JSON.parse(line) as Omit<AgencyCompared<D>, 'counts'> & { counts: { base: ReturnType<typeof packCounts>; change: ReturnType<typeof packCounts> } };
  return { ...r, counts: { base: unpackCounts(r.counts.base), change: unpackCounts(r.counts.change) } };
}

/** A part's own work: each agency's result written as soon as it is read, so none is held in memory. */
export function writePart<D>(slugs: readonly string[], file: string, compare: (slug: string) => AgencyCompared<D>): void {
  const start = Date.now();
  const fd = openSync(file, 'w');
  for (const slug of slugs) writeSync(fd, `${packAgency(compare(slug))}\n`);
  closeSync(fd);
  console.error(`compare part: ${slugs.length} agencies in ${Math.round((Date.now() - start) / 1000)}s, peak memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}

/** Every agency's result from its part's file; throws when one is missing. */
export function readParts<D>(files: readonly string[], slugs: Iterable<string>): Map<string, AgencyCompared<D>> {
  const out = new Map<string, AgencyCompared<D>>();
  for (const file of files) {
    for (const line of readFileSync(file).toString('utf8').split('\n')) {
      if (!line) continue;
      const r = unpackAgency<D>(line);
      out.set(r.slug, r);
    }
  }
  const missing = [...slugs].filter(s => !out.has(s));
  if (missing.length) throw new Error(`The comparison's parts gave no result for ${missing.length} agencies: ${missing.slice(0, 10).join(', ')}`);
  return out;
}

/** Runs the parts at the same time, each a `--part-slugs=<file> --part-out=<file>` run of this same command, and reads them back. */
export async function compareInParts<D>(sizes: ReadonlyMap<string, number>, parts: number): Promise<Map<string, AgencyCompared<D>>> {
  const dir = mkdtempSync(join(tmpdir(), 'compare-parts-'));
  try {
    const files = await Promise.all(splitAgencies(sizes, parts).map((slugs, i) => new Promise<string>((done, fail) => {
      const list = join(dir, `${i}.txt`);
      const out = join(dir, `${i}.jsonl`);
      const fd = openSync(list, 'w');
      writeSync(fd, slugs.join('\n'));
      closeSync(fd);
      const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1), `--part-slugs=${list}`, `--part-out=${out}`], { stdio: ['ignore', 'inherit', 'inherit'] });
      child.on('error', fail);
      child.on('exit', (code, signal) => (code === 0 ? done(out) : fail(new Error(`Part ${i + 1} of the comparison stopped (${signal ?? `exit ${code}`}).`))));
    })));
    return readParts<D>(files, sizes.keys());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
