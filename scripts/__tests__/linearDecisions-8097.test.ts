import { describe, expect, it } from 'vitest';
import { decidedBy, decisionsIn } from '../ops/decidedBy';
import type { LinearComment } from '../ops/findRuleLinear';
import { commentsSince, decidersIn, itemsWithNoDecider, linearDecisions, weekCount } from '../ops/linearDecisions';

// CIV-8097 (Ryan, January 1, 2027): "Please ensure we are tracking who makes each decision. Me, Strategy, or another chat".
let n = 0;
const comment = (id: string, body: string, createdAt = '2027-01-01T16:00:00Z'): LinearComment => ({ id: `c${n++}`, body, createdAt, issue: { identifier: id, title: `About ${id}` } });
const who = (body: string) => decidersIn(body).map(d => d.by);

describe('who a Linear comment says decided', () => {
  it('reads the line however Linear kept it, and everyone named in it', () => {
    expect(who('Moved to Monday.\n\nDecided by: the manager')).toEqual(['the manager']);
    expect(who('* Decided by: Strategy, under [CIV-2](https://linear.app/x/issue/CIV-2/a)')).toEqual(['Strategy']);
    expect(decidersIn('**Decided by:** Strategy, under [CIV-2](https://linear.app/x)')[0].said).toBe('Strategy, under CIV-2');
    expect(who('Decided by: Ryan (the deletion); the manager (keeping the rest)')).toEqual(['Ryan', 'the manager']);
    expect(who('Decided by: Ryan, January 1, 2027, "Sure; go on", in the manager window')).toEqual(['Ryan']);
    expect(who('Decided by: the Costs chat, under CIV-7823')).toEqual(['the Costs chat']);
  });
  it('leaves out a comment that only talks about the line, and the form itself', () => {
    expect(who('It goes in a comment, ending with "Decided by:".\n\n**For the build:** items with no "Decided by:" line')).toEqual([]);
    expect(who('Decided by: <Ryan, Strategy, the manager, or the chat\'s name>')).toEqual([]);
  });
  it('lists one chat\'s by name, with or without "the" and "chat", on the day it was in Toronto', () => {
    const all = linearDecisions([comment('CIV-1', 'Decided by: the Costs chat', '2027-01-02T03:00:00Z'), comment('CIV-2', 'Decided by: Costs', '2027-01-02T06:00:00Z'), comment('CIV-3', 'Decided by: Strategy')]);
    expect(decidedBy(all, 'Costs', '2027-01-01', '2027-01-01').map(d => d.id)).toEqual(['CIV-1']);
    expect(decidedBy(all, 'the costs chat', '2027-01-01', '2027-01-02').map(d => d.id)).toEqual(['CIV-2', 'CIV-1']);
  });
});

describe('the weekly count', () => {
  it('names an item that reads like a decision with nobody named, unless another comment, a link to the log or an entry says who', () => {
    const settled = 'Strategy (Jan 1): settled, and Ryan isn\'t asked.';
    const comments = [
      comment('CIV-1', settled), comment('CIV-2', settled), comment('CIV-2', 'Decided by: Strategy'),
      comment('CIV-3', `${settled} [The rule](https://github.com/x/blob/main/docs/product/decisions/2027-01.md)`), comment('CIV-4', settled),
      comment('CIV-5', 'The manager approved moving it to Monday.'), comment('CIV-6', 'Ryan already picked this on December 18.'), comment('CIV-7', 'The check passed.'),
    ];
    expect(itemsWithNoDecider(comments, new Set(['CIV-4']))).toEqual(['CIV-1', 'CIV-5']);
  });
  it('counts both places, and holds no comment from before the rule to it', () => {
    const log = decisionsIn('### 2026-12-30 — A (CIV-8)\n- Decided by: Strategy, under CIV-8\n### 2026-12-29 — B (CIV-9)\n- Scope: x\n### 2026-12-01 — C (CIV-10)\n- Decided by: Ryan\n').map(d => ({ ...d, file: '2026-12.md' }));
    const lines = weekCount(log, [comment('CIV-1', 'Decided by: Strategy'), comment('CIV-2', 'Ryan\'s answer: 1'), comment('CIV-3', 'Ryan\'s answer: 1', '2026-12-30T16:00:00Z')], '2026-12-26', '2027-01-01').join('\n');
    expect(lines).toContain('Strategy: 1 + 1');
    expect(lines).not.toContain('Ryan:');
    expect(lines).toContain('Nobody named: 1 in the log (2026-12.md:3), and 1 Linear items that read like a decision: CIV-2');
  });
});

it('asks Linear only for the Atlas team\'s comments with the line, and fails rather than list none', async () => {
  const asked: Record<string, unknown>[] = [];
  const ok = (async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).variables.filter);
    return new Response(JSON.stringify({ data: { comments: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } }));
  }) as typeof fetch;
  await commentsSince('2027-01-01', true, () => 'k', ok);
  expect(asked[0]).toEqual({ createdAt: { gte: '2027-01-01T00:00:00Z' }, issue: { team: { key: { eq: 'CIV' } } }, body: { contains: 'Decided by:' } });
  await expect(commentsSince('2027-01-01', true, () => null, ok)).rejects.toThrow('no Linear key');
  await expect(commentsSince('2027-01-01', true, () => 'k', (async () => new Response('', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow('500');
});
