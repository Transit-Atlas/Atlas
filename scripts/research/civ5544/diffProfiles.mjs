// CIV-5544 study only: node diffProfiles.mjs before.heapprofile after.heapprofile
// Sums each sampling profile's live bytes by the nearest pipeline/ or shared/ frame (file:line function) and prints the
// 40 largest growths, then the totals. Counts only: no feed content.
import { readFileSync } from 'node:fs';

function bySite(path) {
  const { head } = JSON.parse(readFileSync(path, 'utf8'));
  const sums = new Map();
  let total = 0;
  const walk = (node, site) => {
    const f = node.callFrame;
    const here = /\/(pipeline|shared)\//.test(f.url) ? `${f.url.replace(/^.*\/(pipeline|shared)\//, '$1/')}:${f.lineNumber + 1} ${f.functionName || '(anonymous)'}` : site;
    if (node.selfSize) { sums.set(here ?? '(outside pipeline)', (sums.get(here ?? '(outside pipeline)') ?? 0) + node.selfSize); total += node.selfSize; }
    for (const c of node.children ?? []) walk(c, here);
  };
  walk(head, null);
  return { sums, total };
}

const [a, b] = process.argv.slice(2).map(bySite);
const mb = x => (x / 1048576).toFixed(1);
const keys = new Set([...a.sums.keys(), ...b.sums.keys()]);
const rows = [...keys].map(k => ({ k, before: a.sums.get(k) ?? 0, after: b.sums.get(k) ?? 0 })).map(r => ({ ...r, d: r.after - r.before }));
rows.sort((x, y) => y.d - x.d);
console.log(`total sampled live: before ${mb(a.total)} MB, after ${mb(b.total)} MB, change ${mb(b.total - a.total)} MB`);
for (const r of rows.slice(0, 40)) console.log(`${mb(r.d).padStart(8)} MB  (${mb(r.before)} -> ${mb(r.after)})  ${r.k}`);
