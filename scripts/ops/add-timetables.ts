#!/usr/bin/env npx tsx
/**
 * CIV-7521: adds the timetable file an agency's live data is missing, and changes nothing else. Some agencies were last built before
 * timetables were uploaded, and their schedules have since ended, so no refresh builds them again and the MCP has no trip times for them.
 *
 *   npx tsx scripts/ops/add-timetables.ts --dir <folder> <slug> [<slug>...]           lists what it would write; writes nothing
 *   npx tsx scripts/ops/add-timetables.ts --dir <folder> <slug> [<slug>...] --write   uploads, only when every agency matches
 *   npx tsx scripts/ops/add-timetables.ts --dir <folder> <slug> [<slug>...] --read-back   compares what is saved with the folder's files
 *
 * An agency that already has a live timetable is refused, unless it is named: --replace <slug> (once for each).
 *
 * <folder>/<slug>/ holds a dry rebuild's <slug>.json and <slug>-timetable.json (process-gtfs --dry-run, ATLAS_RUN_AT the minute the live
 * file was written). Where today's code counts differently, <slug>-then.json is the same feed's route file from that day's code. --write puts files in the live bucket, so it needs Ryan's go-ahead for that run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import '../../pipeline/loadEnv.js';
import { r2Put } from '../../pipeline/r2.js';
import type { Timetable } from '../../shared/timetable.js';
import type { TimetablePointer } from '../../shared/releaseTimetable.js';
import { readBack, readLive, timetableKey, timetableProblems, timetableTimeProblems, type RouteFile } from './addTimetables.js';

const args = process.argv.slice(2), at = args.indexOf('--dir'), write = args.includes('--write'), back = args.includes('--read-back');
const dir = at >= 0 ? args[at + 1] : undefined;
const replace = new Set(args.filter((_, i) => args[i - 1] === '--replace'));
const slugs = args.filter((arg, i) => !arg.startsWith('--') && i !== at + 1 && args[i - 1] !== '--replace');
const unknown = args.filter(arg => arg.startsWith('--') && !['--dir', '--write', '--replace', '--read-back'].includes(arg));
const strays = [...replace].filter(slug => !slugs.includes(slug));
if (at < 0 || !dir || dir.startsWith('--') || !slugs.length || unknown.length || strays.length || args.at(-1) === '--replace' || (back && (write || replace.size))) { console.error('Usage: add-timetables.ts --dir <folder> <slug> [<slug>...] [--replace <one of the slugs>] [--write | --read-back]'); process.exit(2); }

if (back) {
  let wrong = 0;
  for (const slug of slugs) {
    const { ok, line } = await readBack(slug, readFileSync(join(resolve(dir, slug), `${slug}-timetable.json`)));
    if (!ok) wrong += 1;
    console.log(line);
  }
  process.exit(wrong ? 1 : 0);
}

const ready: Array<{ key: string; body: string }> = [];
let refused = 0;
for (const slug of slugs) {
  const key = timetableKey(slug), folder = resolve(dir, slug), built = join(folder, `${slug}.json`), file = join(folder, `${slug}-timetable.json`), then = join(folder, `${slug}-then.json`);
  const route = await readLive(`atlas/${slug}.json`), before = await readLive(key);
  const problems = !existsSync(built) || !existsSync(file) ? ['the folder has no build of it'] : route == null ? ['no live route file']
    : timetableProblems(JSON.parse(route) as RouteFile, JSON.parse(readFileSync(built, 'utf8')) as RouteFile, JSON.parse(readFileSync(file, 'utf8')) as Timetable,
      existsSync(then) ? JSON.parse(readFileSync(then, 'utf8')) as RouteFile : undefined);
  if (before != null && !replace.has(slug)) problems.push(`a live timetable is already there; name it with --replace ${slug} to put this one over it`);
  if (before == null && replace.has(slug)) problems.push('there is no live timetable to replace');
  if (problems.length) {
    refused += 1;
    console.log(`REFUSED ${slug}: ${problems.length} differences\n${problems.slice(0, 10).map(p => `  ${p}`).join('\n')}`);
    continue;
  }
  const body = readFileSync(file, 'utf8'), readOn = (json: string) => (JSON.parse(json) as Timetable).referenceDate;
  const { missed, read, unread } = timetableTimeProblems(JSON.parse(readFileSync(built, 'utf8')) as RouteFile, JSON.parse(body) as Timetable);
  console.log(`MATCHES ${slug}: ${before == null ? 'adds' : `replaces the one read on ${readOn(before)} in`} ${key} (read on ${readOn(body)}, ${Buffer.byteLength(body)} bytes). Rows whose hours match: ${read - missed.length} of ${read}; with no hours to compare: ${unread}${missed.map(m => `\n  hours not matched exactly: ${m}`).join('')}`);
  ready.push({ key, body });
}
console.log(`${ready.length} of ${slugs.length} match the live route file. Keys: ${ready.map(r => r.key).join(', ') || 'none'}`);
if (refused) { console.error('Nothing written: every agency has to match first.'); process.exit(1); }
if (!write) console.log('Dry run: nothing written.');
else for (const { key, body } of ready) { await r2Put(key, body); console.log(`wrote ${key}`); }
// CIV-7775: a release reads its own timetables, so one that holds them doesn't see these.
if (write && ready.length && (JSON.parse((await readLive('atlas/release.json')) ?? '{}') as TimetablePointer).agencyTimetables) console.log('The live release holds its own timetables: Atlas Studio reads these from the next release on.');
