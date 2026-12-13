// CIV-5482: every area's pop-2019.json into one agency table and one area table (CSV) and summary.md. Counts only.
//   node src/pop-2019-summary.mjs --out <dir> <pop-2019.json>...
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const i = process.argv.indexOf('--out');
const out = resolve(process.argv[i + 1]);
const files = process.argv.slice(2).filter((_, k) => k !== i - 2 && k !== i - 1);
const reports = await Promise.all(files.map(async f => JSON.parse(await readFile(f, 'utf8'))));
const change = (a, b) => (a ? ((b - a) / a * 100).toFixed(1) : '');
const agencyRows = [['area', 'agency', 'source', 'read_2019', 'outside_fall', 'routes_at_15_2019', 'routes_at_15_now', 'people_2019', 'people_now', 'change_pct']];
const areaRows = [['area', 'area_people', 'people_2019', 'people_now', 'change_pct']];
for (const r of reports.sort((a, b) => a.area.localeCompare(b.area))) {
  for (const a of r.agencies) agencyRows.push([r.area, a.slug, a.source?.source ?? '', a.source?.readAt ?? '', a.source?.outsideFall ? 'yes' : '', a[2019].routesAt15, a.now.routesAt15, a[2019].people, a.now.people, change(a[2019].people, a.now.people)]);
  areaRows.push([r.area, r.population?.areaPeople ?? '', r.area_total[2019].people, r.area_total.now.people, change(r.area_total[2019].people, r.area_total.now.people)]);
}
const csv = rows => `${rows.map(row => row.map(v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n')}\n`;
await mkdir(out, { recursive: true });
await writeFile(resolve(out, 'agencies.csv'), csv(agencyRows));
await writeFile(resolve(out, 'areas.csv'), csv(areaRows));
const d = reports[0]?.definition;
await writeFile(resolve(out, 'summary.md'), [
  '# CIV-5482: people near weekday every-15 service, fall 2019 and now', '',
  d ? `People within a ${d.walkMinutes}-minute walk (${d.walkMetres} m on streets at ${d.walkingSpeedMps} m/s) of stops with weekday service every ${d.frequentMinutes} minutes or better across ${d.window.key} (${d.window.startMin / 60}:00-${d.window.endMin / 60}:00, rule ${d.rule}), on today's population and walking network. The earlier coverage study counted from 6 AM, so its figures differ.` : '', '',
  `${reports.length} areas, ${agencyRows.length - 1} agencies. Agency rows count people near that agency's own stops; area rows count all its agencies' stops together (routes never added up).`, '',
].join('\n'));
console.log(`${agencyRows.length - 1} agencies, ${reports.length} areas -> ${out}`);
