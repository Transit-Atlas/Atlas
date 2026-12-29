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
import { parseArgs } from 'node:util';
import { listBuses } from './card-timetable/listing';

const text = { type: 'string' } as const;
// parseArgs refuses a flag it doesn't know.
const { values } = parseArgs({ options: { zip: text, route: text, day: text, hours: text, direction: text, stop: text, date: text } });
const { zip, route, day, hours, direction, stop } = values;
if (!zip || !route || !day) throw new Error('--zip, --route and --day are required.');
const date = values.date ?? new Date().toISOString().slice(0, 10).replace(/-/g, '');

console.log(await listBuses(readFileSync(zip), { route, day, date, hours, direction, stop }));
