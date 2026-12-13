// CIV-5482: the workflow's job lists. smoke = the catalog's smoke agencies; full = every agency in the catalog.
//   node src/pop-2019-plan.mjs --mode smoke|full --index public/data/index.json
// Prints { agencies: [slug], areas: [{ area, agencies: "a,b" }], unresolved: [slug] }. A full run with any feed still
// unresolved (no file yet) stops here, naming them, so no partial table goes out as the whole.
import { readFile } from 'node:fs/promises';
import { stateFips, PRUID } from './population.mjs';

export function planPop2019(catalog, index, mode) {
  const slugs = mode === 'smoke' ? catalog.smoke : Object.keys(catalog.feeds).sort();
  const unresolved = slugs.filter(s => !['url', 'history'].includes(catalog.feeds[s]?.source) || (catalog.feeds[s].source === 'url' && !catalog.feeds[s].url));
  const byArea = new Map();
  for (const slug of slugs) {
    const agency = index.agencies.find(a => a.slug === slug);
    if (!agency) throw new Error(`${slug} is not in Atlas's agency index`);
    const area = agency.region === 'Newfoundland' ? 'Newfoundland and Labrador' : agency.region;
    if (!PRUID[area] && !stateFips(area)) throw new Error(`${slug}: region ${agency.region} is not a US state or Canadian province`);
    (byArea.get(area) ?? byArea.set(area, []).get(area)).push(slug);
  }
  return { agencies: slugs, areas: [...byArea].sort(([a], [b]) => a.localeCompare(b)).map(([area, list]) => ({ area, agencies: list.join(',') })), unresolved };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = name => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
  const mode = arg('mode');
  if (!['smoke', 'full'].includes(mode)) throw new Error('--mode smoke|full');
  const catalog = JSON.parse(await readFile(new URL('../catalog/pop-2019-feeds.json', import.meta.url), 'utf8'));
  const plan = planPop2019(catalog, JSON.parse(await readFile(arg('index'), 'utf8')), mode);
  if (plan.unresolved.length) { console.error(`No fall-2019 file yet for: ${plan.unresolved.join(', ')}`); process.exit(1); }
  console.log(JSON.stringify(plan));
}
