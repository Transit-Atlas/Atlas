/**
 * CIV-4412: the 19 cases of rework or re-asking from 2026-11-23 to 12-07 (the count on CIV-4412), each as a chat
 * would have asked before building or filing, with where the answer already was. `npx tsx scripts/ops/find-rule-eval.ts`
 * prints found / missed per case; a case is found when a hit in the top 5
 * matches its source.
 */
import { resolve } from 'node:path';
import { loadChunks, search, type Hit } from './findRule';

export interface EvalCase { id: string; query: string; source: RegExp }

export const FIND_RULE_CASES: readonly EvalCase[] = [
  { id: 'CIV-4368', query: 'night service only one direction runs at night', source: /Every direction must pass|every direction must pass/ },
  { id: 'CIV-4218', query: 'neither kind of trip rated which kind draws the line', source: /neither kind of trip/i },
  { id: 'CIV-4198/4202/4280', query: "row's own wait for every agency", source: /own wait|one rule for every agency/i },
  { id: 'CIV-4309/2094/4386', query: 'tools are down answer from memory', source: /from memory/i },
  { id: 'CIV-4384/4391/4376', query: 'schedule end date in every answer', source: /end date/i },
  { id: 'CIV-4257..4279', query: 'hand-type a shared value', source: /hand-type|shared source|one shared/i },
  { id: 'CIV-4198/4247 review', query: 'review page option labels in his words', source: /option labels|his words|word for word/i },
  { id: 'CIV-4408', query: 'branch counts only when it runs steadily', source: /run[s]? steadily/i },
  { id: 'CIV-4389/3910/3920', query: 'stop_frequency leaves out Overnight', source: /#2138/ },
  { id: 'CIV-4365/4366', query: 'stop_frequency allRoutes counts other lines', source: /#222[78]/ },
  { id: 'CIV-4246/4247', query: 'slower branch drawn in the main line colour', source: /#2201|main shared stretch/i },
  { id: 'CIV-4299/4298/3992/4334', query: 'SFMTA 38 route card row', source: /#2164|#2205|#2208/ },
  { id: 'CIV-4312/4313/4310', query: '1:30 AM Sunday which day schedule', source: /#2213|runs past midnight|Saturday's Late/ },
  { id: 'CIV-3942/4388', query: 'TTC 305 leaves out a stop', source: /#2149/ },
  { id: 'CIV-4402', query: 'audit checks what the route card shows', source: /parity|what the card shows/i },
  { id: 'CIV-4347/4353', query: 'our own chats hit the MCP daily limit', source: /daily limit|daily cap/i },
  { id: 'CIV-4247 rule', query: 'main shared stretch read as one', source: /main shared stretch/i },
  { id: 'CIV-4218/#1719 design', query: '#1719', source: /#1719/ },
  { id: 'CIV-4350/4233/4314', query: 'hosted MCP runs older code than the Mac', source: /mcp:versions|version-check|older code|same commit/i },
];

export function evaluate(find: (q: string) => Hit[]): Array<{ c: EvalCase; hit: Hit | null }> {
  return FIND_RULE_CASES.map(c => ({ c, hit: find(c.query).find(h => c.source.test(`${h.file} ${h.text}`)) ?? null }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Linear bugs have a list of their own in a run (CIV-7185), so they take none of the five places here.
  const chunks = loadChunks(resolve(import.meta.dirname, '../..')).filter(c => c.kind !== 'bugs');
  const res = evaluate(q => search(chunks, q, 5));
  for (const { c, hit } of res) console.log(`${hit ? 'found ' : 'MISSED'} ${c.id}: "${c.query}"${hit ? ` -> ${hit.line ? `${hit.file}:${hit.line}` : hit.file}` : ''}`);
  console.log(`${res.filter(r => r.hit).length} of ${res.length} found`);
}
