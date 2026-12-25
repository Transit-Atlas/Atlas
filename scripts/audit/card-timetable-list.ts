#!/usr/bin/env npx tsx
/**
 * CIV-7307: lists a route's buses and waits from a timetable zip, to check a card by hand. Read-only.
 *
 *   npx tsx scripts/audit/card-timetable-list.ts --zip=tmp/feeds/<slug>.zip --route=<number or id> --day=Weekday
 *     [--hours=amPeak or 6-9] [--direction=0] [--stop=<id or words from its name>] [--date=YYYYMMDD]
 *
 * With no --stop each trip is listed first stop to last. --date is where the reading starts (today if left out).
 * In the cloud: ../_tools/run-heavy.sh --cloud --feed <slug> npx tsx scripts/audit/card-timetable-list.ts ...
 */
import { readFileSync } from 'node:fs';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { listBuses } from './card-timetable/listing';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--zip': 'value', '--route': 'value', '--day': 'value', '--hours': 'value', '--direction': 'value', '--stop': 'value', '--date': 'value' });
const opt = (name: string) => {
  const joined = args.find(a => a.startsWith(`${name}=`));
  if (joined) return joined.slice(name.length + 1);
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const zip = opt('--zip'), route = opt('--route'), day = opt('--day');
if (!zip || !route || !day) throw new Error('--zip, --route and --day are required.');
const date = opt('--date') ?? new Date().toISOString().slice(0, 10).replace(/-/g, '');

console.log(await listBuses(readFileSync(zip), { route, day, date, hours: opt('--hours'), direction: opt('--direction'), stop: opt('--stop') }));
