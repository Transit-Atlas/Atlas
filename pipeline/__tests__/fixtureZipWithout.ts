import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';

/**
 * A fixture zipped without the trips whose last stop is named `lastStopName` (a control run: what a row reads with a
 * pattern's trips taken out of the feed). Simple CSV split: the fixtures it is used on have no quoted commas in the
 * columns read here.
 */
export async function fixtureZipWithout(name: string, lastStopName: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const read = (file: string) => readFileSync(resolve(dir, file), 'utf8').replace(/\r/g, '').trim().split('\n');
  const table = (file: string) => {
    const [header, ...lines] = read(file);
    return { header, col: header.split(','), lines };
  };
  const stops = table('stops.txt');
  const stopName = new Map(stops.lines.map(l => l.split(',')).map(f => [f[stops.col.indexOf('stop_id')], f[stops.col.indexOf('stop_name')]?.trim()]));
  const times = table('stop_times.txt');
  const [tripCol, stopCol, seqCol] = ['trip_id', 'stop_id', 'stop_sequence'].map(c => times.col.indexOf(c));
  const last = new Map<string, { seq: number; stop: string }>();
  for (const f of times.lines.map(l => l.split(','))) {
    const seq = Number(f[seqCol]);
    const cur = last.get(f[tripCol]);
    if (!cur || seq > cur.seq) last.set(f[tripCol], { seq, stop: f[stopCol] });
  }
  const dropped = new Set([...last].filter(([, l]) => stopName.get(l.stop) === lastStopName).map(([trip]) => trip));
  if (dropped.size === 0) throw new Error(`no trips end at ${lastStopName} in ${name}`);
  const trips = table('trips.txt');
  const tripIdCol = trips.col.indexOf('trip_id');
  const zip = new JSZip();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.txt')) continue;
    if (file === 'trips.txt') zip.file(file, [trips.header, ...trips.lines.filter(l => !dropped.has(l.split(',')[tripIdCol]))].join('\n'));
    else zip.file(file, readFileSync(resolve(dir, file)));
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}
