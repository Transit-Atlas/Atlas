/**
 * CIV-4173: rebuilds config/live/ttc-traffic-signals.json, the traffic signals the stuck-time red-light test reads
 * (shared/liveStuck.ts redLightSignal), from the City of Toronto's "Traffic Signals Tabular" CSV. Run by hand when the
 * signals change; not run by CI.
 *   1. Download traffic-signal-4326.csv from https://open.toronto.ca/dataset/traffic-signals-tabular/
 *   2. npx tsx scripts/live/live-traffic-signals.ts <path to the csv> <download date, YYYY-MM-DD>
 * Writes each signal's lat/lon (5 decimals) and a name ("King St W / Spadina Ave"), plus the source, licence and date.
 */
import { readFileSync, writeFileSync } from 'fs';
import { trafficSignalsPath, type TrafficSignalFile } from './live-agency-config.js';
import { csvRows } from './live-agency-summary.js';

const present = (x: string | undefined) => (x && x !== 'None' ? x.trim() : '');
const title = (x: string) => x.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

const [csvPath, downloaded] = process.argv.slice(2);
if (!csvPath || !/^\d{4}-\d{2}-\d{2}$/.test(downloaded ?? '')) {
  console.error('usage: npx tsx scripts/live/live-traffic-signals.ts <traffic-signal-4326.csv> <download date YYYY-MM-DD>');
  process.exit(1);
}
const [header, ...rows] = csvRows(readFileSync(csvPath, 'utf8'));
const col = (name: string) => { const i = header.indexOf(name); if (i < 0) throw new Error(`no ${name} column`); return i; };
const [main, side1, side2, mid, geom] = ['MAIN_STREET', 'SIDE1_STREET', 'SIDE2_STREET', 'MIDBLOCK_ROUTE', 'geometry'].map(col);
const signals: [number, number, string][] = [];
for (const r of rows) {
  const coords = (JSON.parse(r[geom]) as { coordinates: [number, number][] }).coordinates?.[0];
  if (!coords) continue;
  const cross = [present(r[side1]), present(r[side2])].filter(Boolean).join(' & ') || present(r[mid]);
  signals.push([round5(coords[1]), round5(coords[0]), title([present(r[main]), cross].filter(Boolean).join(' / '))]);
}
const file: TrafficSignalFile = {
  meta: {
    source: 'City of Toronto Open Data, Traffic Signals Tabular (traffic-signal-4326.csv)',
    url: 'https://open.toronto.ca/dataset/traffic-signals-tabular/',
    licence: 'Open Government Licence – Toronto',
    downloaded,
    count: signals.length,
  },
  signals,
};
const out = trafficSignalsPath('ttc');
writeFileSync(out, `{"meta":${JSON.stringify(file.meta, null, 2)},\n"signals":[\n${signals.map(s => JSON.stringify(s)).join(',\n')}\n]}\n`);
console.log(`${out}: ${signals.length} signals`);
