import fs from 'node:fs'; import { gzipSync } from 'node:zlib';
const [C, ROOT] = process.argv.slice(2), m = await import(`${C}/scripts/audit/perStop.ts`), code = await m.loadStopCardCode();
const at = new Map<string, string>(); for (const f of fs.readdirSync(ROOT, { recursive: true }) as string[]) if (f.endsWith('.json')) at.set(f.split('/').at(-1)!, `${ROOT}/${f}`);
const js = (f: string) => JSON.parse(fs.readFileSync(at.get(f)!, 'utf8')), want = fs.readFileSync('/tmp/d3-nm/want.tsv', 'utf8').trim().split('\n').map(l => l.split('\t'));
const FIX: any[] = [['octranspo', '63', 'Weekday', '3057_stn'], ['gptc', 'R-BMX', 'Weekday', '3'], ['njt', '505', 'Weekday', '272'], ['wichita', 'Rt. 22 East Harr', 'Weekday', '11012'], ['brownsville', 'TL-60', 'Weekday', 'TL-225'], ['athens-oh', 'CY', 'Weekday', '190935']], fix: any = {}, out: string[] = [];
fs.mkdirSync('/tmp/d3-nm/out', { recursive: true });
for (const s of new Set(want.map(w => w[0]))) {
  const features = js(`${s}.json`).features, e = js(`${s}-stop-edges.json`); m.DIRS.clear(); const rows = m.stopCardRows(code, s, features, e);
  for (const w of want.filter(w => w[0] === s)) { const key = `${w[1]}|${w[2]}|${w[3]}|${w[5]}`, name = m.DIRS.get(`${key}\t${w[4]}`), r = rows.get(key)?.get(w[4]); const same = [...m.DIRS].filter(([k, v]: any) => v === name).length; console.log(['NAME', name ?? 'NONE', same, r ? `every ${r.figure}, ${r.words}` : 'no row', w[7]].join('\t')); out.push([...w, name ?? 'NONE', same].join('\t')); }
  const f = FIX.find(f => f[0] === s); if (!f) continue;
  const ids = new Set(features.filter((x: any) => x.properties.stopId == null && x.properties.day === f[2] && [x.properties.routeShortName, x.properties.routeId].map(String).includes(f[1])).map((x: any) => String(x.properties.routeId))), stops = new Set(features.filter((x: any) => x.properties.stopId != null).map((x: any) => String(x.properties.stopId)));
  const t = (v: any) => { if (v && typeof v === 'object' && !Array.isArray(v)) { const k = Object.keys(v); if (k.length && k.filter(x => stops.has(x)).length * 2 >= k.length) return Object.fromEntries(Object.entries(v).filter(([x]) => x === f[3])); } return v; };
  const keep = features.filter((x: any) => x.properties.stopId != null ? String(x.properties.stopId) === f[3] : ids.has(String(x.properties.routeId)) && x.properties.day === f[2]).map((x: any) => x.properties.stopId != null ? x : ({ type: 'Feature', geometry: null, properties: Object.fromEntries(Object.entries(x.properties).map(([k, v]) => [k, t(v)]).filter(([, v]) => v != null && JSON.stringify(v) !== '{}')) }));
  const mine = (k: string) => ids.has(k.split('|')[0]) && k.includes(`|${f[2]}|`), E: any = { version: e.version, edges: { [f[3]]: Object.fromEntries(Object.entries(e.edges?.[f[3]] ?? {}).filter(([k]) => mine(k))) }, leaving: Object.fromEntries(Object.entries(e.leaving ?? {}).filter(([r]) => ids.has(r)).map(([r, x]: any) => [r, Object.fromEntries(Object.entries(x).filter(([k]) => k === f[3]))])), ownLeaving: e.ownLeaving };
  for (const sec of ['uneven', 'threeBuses']) E[sec] = Object.fromEntries(Object.entries(e[sec] ?? {}).filter(([k]) => mine(k)));
  fix[s] = { features: keep, edges: E }; console.log('FIX', s, keep.length, JSON.stringify(fix[s]).length);
}
fs.writeFileSync('/tmp/d3-nm/out/names.tsv', out.join('\n') + '\n'); fs.writeFileSync('/tmp/d3-nm/out/fix.json.gz', gzipSync(JSON.stringify(fix))); console.log('DONE', out.length);
