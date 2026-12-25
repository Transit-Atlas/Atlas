#!/usr/bin/env npx tsx
/**
 * CIV-7521: adds the timetable file an agency's live data is missing, and changes nothing else. Some agencies were last built before
 * timetables were uploaded, and their schedules have since ended, so no refresh builds them again and the MCP has no trip times for them.
 *
 *   npx tsx scripts/ops/add-timetables.ts --dir <folder> <slug> [<slug>...]           lists what it would write; writes nothing
 *   npx tsx scripts/ops/add-timetables.ts --dir <folder> <slug> [<slug>...] --write   uploads, only when every agency matches
 *
 * <folder>/<slug>/ holds a dry rebuild's files (reprocess-derived-artifacts, ATLAS_RUN_AT on the day the live file was built). --write
 * puts files in the live bucket, so it needs Ryan's go-ahead for that run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import '../../pipeline/loadEnv.js';
import { r2Put } from '../../pipeline/r2.js';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths.js';
import type { Timetable } from '../../shared/timetable.js';
import { timetableKey, timetableProblems, type RouteFile } from './addTimetables.js';

const args = process.argv.slice(2), at = args.indexOf('--dir'), write = args.includes('--write');
const dir = at >= 0 ? args[at + 1] : undefined;
const slugs = args.filter((arg, i) => !arg.startsWith('--') && i !== at + 1);
const unknown = args.filter(arg => arg.startsWith('--') && arg !== '--dir' && arg !== '--write');
if (at < 0 || !dir || dir.startsWith('--') || !slugs.length || unknown.length) { console.error('Usage: add-timetables.ts --dir <folder> <slug> [<slug>...] [--write]'); process.exit(2); }

const live = async (key: string): Promise<string | null> => {
  const res = await fetch(`${DEFAULT_R2_PUBLIC_URL}/${key}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${key}: ${res.status}`);
  return res.text();
};

const ready: Array<{ key: string; body: string }> = [];
let refused = 0;
for (const slug of slugs) {
  const key = timetableKey(slug), folder = resolve(dir, slug), built = join(folder, `${slug}.json`), file = join(folder, `${slug}-timetable.json`);
  const route = await live(`atlas/${slug}.json`);
  const problems = !existsSync(built) || !existsSync(file) ? ['the folder has no build of it'] : route == null ? ['no live route file']
    : timetableProblems(JSON.parse(route) as RouteFile, JSON.parse(readFileSync(built, 'utf8')) as RouteFile, JSON.parse(readFileSync(file, 'utf8')) as Timetable);
  if (problems.length) {
    refused += 1;
    console.log(`REFUSED ${slug}: ${problems.length} differences\n${problems.slice(0, 10).map(p => `  ${p}`).join('\n')}`);
    continue;
  }
  const body = readFileSync(file, 'utf8'), before = await live(key);
  console.log(`MATCHES ${slug}: ${before == null ? 'adds' : 'replaces'} ${key} (${Buffer.byteLength(body)} bytes)`);
  ready.push({ key, body });
}
console.log(`${ready.length} of ${slugs.length} match the live route file. Keys: ${ready.map(r => r.key).join(', ') || 'none'}`);
if (refused) { console.error('Nothing written: every agency has to match first.'); process.exit(1); }
if (!write) console.log('Dry run: nothing written.');
else for (const { key, body } of ready) { await r2Put(key, body); console.log(`wrote ${key}`); }
