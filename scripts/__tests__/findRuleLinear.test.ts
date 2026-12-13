/**
 * CIV-4412 (a): find-rule's copy of Ryan's answers in Linear comments, with a fake key and a fake Linear.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { answersMarkdown, refreshLinearAnswers, type LinearComment } from '../ops/findRuleLinear';

const FAKE_KEY = 'lin_api_FAKE_TEST_KEY_0000';
const comment = (identifier: string, createdAt: string, body: string): LinearComment => ({ body, createdAt, issue: { identifier, title: `Item ${identifier}` } });
const pages: LinearComment[][] = [
  [comment('CIV-1', '2026-12-05T10:00:00Z', 'Ryan picked "1": every direction must pass'), comment('CIV-2', '2026-12-06T10:00:00Z', 'Ryan is out today')],
  [comment('CIV-3', '2026-12-07T09:00:00Z', 'For Ryan to look at: where should Atlas time the first wait?\nOptions…')],
];

describe("find-rule's Linear answers copy (CIV-4412 a)", () => {
  it('keeps only comments that record his answers or words, newest first, one line each', () => {
    const text = answersMarkdown(pages.flat());
    const lines = text.split('\n').filter(l => l.startsWith('- '));
    expect(lines).toEqual([
      '- CIV-3 (2026-12-07, Item CIV-3): For Ryan to look at: where should Atlas time the first wait? Options…',
      '- CIV-1 (2026-12-05, Item CIV-1): Ryan picked "1": every direction must pass',
    ]);
  });

  it('sends the key only in the Authorization header, follows pages, and never writes the key', async () => {
    const seen: Array<{ auth: string | null; after: string | null }> = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const after = JSON.parse(String(init.body)).variables.after as string | null;
      seen.push({ auth: new Headers(init.headers).get('Authorization'), after });
      const i = after ? 1 : 0;
      return new Response(JSON.stringify({ data: { comments: { nodes: pages[i], pageInfo: { hasNextPage: i === 0, endCursor: i === 0 ? 'c1' : null } } } }));
    }) as unknown as typeof fetch;
    const file = join(mkdtempSync(join(tmpdir(), 'find-rule-linear-')), 'linear-answers.md');
    expect(await refreshLinearAnswers(FAKE_KEY, fakeFetch, file)).toBe(2);
    expect(seen).toEqual([{ auth: FAKE_KEY, after: null }, { auth: FAKE_KEY, after: 'c1' }]);
    expect(readFileSync(file, 'utf8')).not.toContain(FAKE_KEY);
  });
});
