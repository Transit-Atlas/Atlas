import { describe, expect, it } from 'vitest';
import { applyDecision, buildTools, type Decision, type Seen } from '../agents/bug-triage';

// CIV-5664: bug-triage's main is split into buildTools, askClaude and applyDecision. These pin the three write paths and
// the tool list with the literal calls and IDs the old inline code made.

const decision = (over: Partial<Decision>): Decision => ({
  decision: 'new', match_linear: null, match_github: [], chat_label: 'Chat: Data', scope_class: 'Single agency',
  scope_note: 'TTC', title: 'TTC 501 shows every 10 at night', summary: 'It runs every 30.', ...over,
} as Decision);
const issue = { number: 12, url: 'https://github.com/x/y/issues/12', title: 't', body: 'b' } as never;

function fakeLinear(opts: { duplicateFails?: string } = {}) {
  const calls: unknown[][] = [];
  return {
    calls,
    linear: {
      getIssue: async (id: string) => { calls.push(['getIssue', id]); return { id: 'uuid-match', identifier: id }; },
      addComment: async (id: string, body: string) => { calls.push(['addComment', id, body.split('\n')[0]]); },
      markDuplicate: async (a: string, b: string) => { calls.push(['markDuplicate', a, b]); },
      updateIssue: async (id: string, u: Record<string, unknown>) => {
        calls.push(['updateIssue', id, Object.keys(u).sort().join(','), u.state]);
        if (opts.duplicateFails && u.state === 'Duplicate') throw new Error(opts.duplicateFails);
      },
      createIssue: async (i: Record<string, unknown>) => { calls.push(['createIssue', i.title, i.labels, i.state]); return { identifier: 'CIV-900' }; },
    } as never,
  };
}
const synced = { id: 'uuid-synced', identifier: 'CIV-800', description: 'old text' };

describe('CIV-5664: applyDecision writes as main did', () => {
  it('a match comments on the match and marks the synced item a duplicate', async () => {
    const { linear, calls } = fakeLinear();
    expect(await applyDecision(linear, decision({ decision: 'match', match_linear: 'CIV-100' }), issue, synced)).toBe('CIV-100');
    expect(calls).toEqual([
      ['getIssue', 'CIV-100'],
      ['addComment', 'uuid-match', 'GitHub #12 reports the same problem: https://github.com/x/y/issues/12'],
      ['markDuplicate', 'uuid-synced', 'uuid-match'],
      ['updateIssue', 'uuid-synced', 'state,teamKey', 'Duplicate'],
    ]);
  });
  it('a team with no Duplicate state keeps the relation alone; any other error still throws', async () => {
    const ok = fakeLinear({ duplicateFails: 'state "Duplicate" not found' });
    expect(await applyDecision(ok.linear, decision({ decision: 'match', match_linear: 'CIV-100' }), issue, synced)).toBe('CIV-100');
    const bad = fakeLinear({ duplicateFails: 'network down' });
    await expect(applyDecision(bad.linear, decision({ decision: 'match', match_linear: 'CIV-100' }), issue, synced)).rejects.toThrow('network down');
  });
  it('a match with no synced item only comments', async () => {
    const { linear, calls } = fakeLinear();
    expect(await applyDecision(linear, decision({ decision: 'match', match_linear: 'CIV-100' }), issue, null)).toBe('CIV-100');
    expect(calls.map(c => c[0])).toEqual(['getIssue', 'addComment']);
  });
  it('a new report updates the synced item', async () => {
    const { linear, calls } = fakeLinear();
    expect(await applyDecision(linear, decision({}), issue, synced)).toBe('CIV-800');
    expect(calls).toEqual([['updateIssue', 'uuid-synced', 'addLabels,description,project,state,teamKey', 'Todo']]);
  });
  it('a new report with no synced item files a new one', async () => {
    const { linear, calls } = fakeLinear();
    expect(await applyDecision(linear, decision({}), issue, null)).toBe('CIV-900');
    expect(calls).toEqual([['createIssue', 'TTC 501 shows every 10 at night', ['Claude', 'Bug', 'Chat: Data'], 'Todo']]);
  });
});

describe('CIV-5664: buildTools', () => {
  it('gives the two search tools, and Linear hits skip the synced item and are recorded as seen', async () => {
    const seen: Seen = { linear: new Set(), github: new Set() };
    const linear = { searchIssues: async () => [{ identifier: 'CIV-1', state: 'Todo', title: 'a' }, { identifier: 'CIV-800', state: 'Todo', title: 'self' }] } as never;
    const notSelf = <T extends { identifier: string }>(hits: T[]) => hits.filter(h => h.identifier !== 'CIV-800');
    const tools = buildTools(linear, 'token', notSelf, seen);
    expect(tools.map(t => t.definition.name)).toEqual(['search_linear', 'search_github_issues']);
    expect(await tools[0].run({ term: 'x' })).toBe('CIV-1 [Todo] a');
    expect([...seen.linear]).toEqual(['CIV-1']);
  });
});
