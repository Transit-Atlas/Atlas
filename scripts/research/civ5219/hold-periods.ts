/**
 * CIV-5219 dry count (read-only; never writes to R2). For each headway-shift hold in holds.json, reads two archived zips
 * from the private archive with read-only keys: the held zip (the newest uploaded by the hold's date) and the live one
 * (its key from the agency config's git history when known, else the newest uploaded before the held one). For each zip
 * it finds the reference date the pipeline would pick (live: a week before the hold, as the last run showed it; held: on
 * the hold's date) and the service period around it: the calendar rows running that day, first start to last end.
 * Strategy's rule passes the hold when the live period ended before the hold's date and the held period had started.
 *   npx tsx scripts/research/civ5219/hold-periods.ts scripts/research/civ5219/holds.json
 */
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { parseCsv, synthesizeCalendarFromDates } from '../../../pipeline/parseGtfs';
import { detectReferenceDate } from '../../../pipeline/transit-calendar';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../../pipeline/r2';
import type { GtfsCalendar, GtfsCalendarDate } from '../../../types/gtfs';

interface Hold { slug: string; date: string; live?: string }
const ymd = (iso: string) => iso.replaceAll('-', '');
const daysBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

async function period(buf: Buffer, asOf: string): Promise<{ ref: string; start: string; end: string; feedEnd: string }> {
  const zip = await JSZip.loadAsync(buf);
  const rows = async <T>(name: string): Promise<T[]> => {
    const f = zip.file(name) ?? zip.file(Object.keys(zip.files).find(k => k.endsWith(`/${name}`)) ?? '');
    return f ? parseCsv<T>(await f.async('text')) : [];
  };
  const calendarDates = await rows<GtfsCalendarDate>('calendar_dates.txt');
  let calendar = await rows<GtfsCalendar>('calendar.txt');
  if (!calendar.length) calendar = synthesizeCalendarFromDates(calendarDates);
  const trips = await rows<{ service_id: string; route_id: string }>('trips.txt');
  const used = new Set(trips.map(t => t.service_id));
  calendar = calendar.filter(c => used.has(c.service_id));
  process.env.ATLAS_RUN_AT = `${asOf}T12:00:00Z`;
  const ref = detectReferenceDate(calendar, calendarDates, trips);
  const running = calendar.filter(c => c.start_date <= ref && c.end_date >= ref);
  const added = calendarDates.filter(d => d.date === ref && d.exception_type === '1').map(d => d.date);
  const starts = [...running.map(c => c.start_date), ...added];
  const ends = [...running.map(c => c.end_date), ...added];
  const feedEnd = [...calendar.map(c => c.end_date), ...calendarDates.map(d => d.date)].sort().at(-1) ?? '?';
  return { ref, start: starts.sort()[0] ?? '?', end: ends.sort().at(-1) ?? '?', feedEnd };
}

const holds = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Hold[];
let passes = 0;
for (const h of holds) {
  const objects = (await r2ListArchiveObjects(`gtfs/archive/${h.slug}/`))
    .filter(o => o.key.endsWith('.zip') && o.lastModified)
    .sort((a, b) => a.lastModified!.getTime() - b.lastModified!.getTime());
  const cutoff = Date.parse(`${h.date}T23:59:59Z`);
  const held = objects.filter(o => o.lastModified!.getTime() <= cutoff).at(-1);
  const live = h.live ? objects.find(o => o.key.includes(`/${h.live}`)) : objects.filter(o => held && o.lastModified! < held.lastModified! && o.key !== held.key).at(-1);
  if (!held || !live) { console.log(`${h.slug} ${h.date}: unknown (held ${held?.key ?? 'none'}, live ${live?.key ?? 'none'})`); continue; }
  if (held.key === live.key) { console.log(`${h.slug} ${h.date}: unknown (held and live are the same zip ${held.key})`); continue; }
  const [l, n] = await Promise.all([r2GetArchiveBuffer(live.key), r2GetArchiveBuffer(held.key)]);
  if (!l || !n) { console.log(`${h.slug} ${h.date}: unknown (zip missing)`); continue; }
  const lp = await period(l, daysBefore(h.date, 7));
  const np = await period(n, h.date);
  const ended = lp.end < ymd(h.date);
  const started = np.start <= ymd(h.date);
  if (ended && started) passes++;
  console.log(`${h.slug} ${h.date}: ${ended && started ? 'PASS' : 'hold'} | live ${live.key.split('/').pop()} ref ${lp.ref} period ${lp.start}-${lp.end} (feed to ${lp.feedEnd}) | held ${held.key.split('/').pop()} ref ${np.ref} period ${np.start}-${np.end} (feed to ${np.feedEnd})`);
}
console.log(`rule passes ${passes} of ${holds.length}`);
