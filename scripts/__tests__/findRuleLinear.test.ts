/**
 * CIV-4412 (a), CIV-7185 part 5: find-rule's copies of Ryan's Linear answers and of the GitHub issue titles, with a fake
 * key, a fake Linear and a fake gh.
 */
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { issueChunks, issuesFile, linearAnswerChunks, linearAnswersFile } from '../ops/findRule';
import { type Gh, refreshGithubTitles } from '../ops/findRuleFresh';
import { type LinearComment, refreshLinearAnswers } from '../ops/findRuleLinear';

const FAKE_KEY = 'lin_api_FAKE_TEST_KEY_0000';
const HOUR = 3600_000;
const home = () => mkdtempSync(join(tmpdir(), 'find-rule-copies-'));
const comment = (identifier: string, createdAt: string, body: string): LinearComment => ({ id: `c-${identifier}`, body, createdAt, issue: { identifier, title: `Item ${identifier}` } });

/** A fake Linear that serves these pages of comments and notes what each request asked for. */
function fakeLinear(pages: LinearComment[][]) {
  const seen: Array<{ auth: string | null; after: string | null; since: string }> = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const { after, filter } = JSON.parse(String(init.body)).variables as { after: string | null; filter: { updatedAt: { gte: string } } };
    const since = filter.updatedAt.gte;
    seen.push({ auth: new Headers(init.headers).get('Authorization'), after, since });
    const i = after ? Number(after) : 0;
    const hasNextPage = i < pages.length - 1;
    return new Response(JSON.stringify({ data: { comments: { nodes: pages[i], pageInfo: { hasNextPage, endCursor: hasNextPage ? String(i + 1) : null } } } }));
  }) as unknown as typeof fetch;
  return { fetchImpl, seen };
}
const first: LinearComment[][] = [
  [comment('CIV-1', '2026-12-05T10:00:00Z', 'Ryan picked "1": every direction must pass'), comment('CIV-2', '2026-12-06T10:00:00Z', 'Ryan is out today')],
  [comment('CIV-3', '2026-12-07T09:00:00Z', 'For Ryan to look at: where should Atlas time the first wait?\nOptions…')],
];
const key = () => FAKE_KEY;

describe("find-rule's Linear answers copy (CIV-4412 a)", () => {
  it('keeps only comments that record his answers or words, newest first, each at its line in the copy', async () => {
    const h = home();
    expect(await refreshLinearAnswers({ home: h, key, fetchImpl: fakeLinear(first).fetchImpl })).toBeNull();
    const chunks = linearAnswerChunks(h);
    expect(chunks.map(c => c.text)).toEqual([
      '- CIV-3 (2026-12-07, Item CIV-3): For Ryan to look at: where should Atlas time the first wait? Options…',
      '- CIV-1 (2026-12-05, Item CIV-1): Ryan picked "1": every direction must pass',
    ]);
    expect(readFileSync(linearAnswersFile(h), 'utf8').split('\n')[chunks[1].line - 1]).toContain('CIV-1');
  });

  it('sends the key only in the Authorization header, follows pages, and never writes the key', async () => {
    const h = home();
    const { fetchImpl, seen } = fakeLinear(first);
    await refreshLinearAnswers({ home: h, key, fetchImpl });
    expect(seen.map(s => [s.auth, s.after])).toEqual([[FAKE_KEY, null], [FAKE_KEY, '1']]);
    expect(readFileSync(linearAnswersFile(h), 'utf8')).not.toContain(FAKE_KEY);
  });

  it('then asks only for what changed since, and replaces an answer that was edited (CIV-7185)', async () => {
    const h = home();
    const start = Date.parse('2026-12-24T09:00:00Z');
    await refreshLinearAnswers({ home: h, key, fetchImpl: fakeLinear(first).fetchImpl, now: start });
    const next = fakeLinear([[comment('CIV-1', '2026-12-05T10:00:00Z', 'Ryan picked "2" after all'), comment('CIV-4', '2026-12-24T10:00:00Z', 'Ryan said: "yes"')]]);
    await refreshLinearAnswers({ home: h, key, fetchImpl: next.fetchImpl, now: start + HOUR });
    expect(next.seen.map(s => s.since)).toEqual(['2026-12-24T08:55:00.000Z']);
    expect(linearAnswerChunks(h).map(c => c.text.slice(0, 7))).toEqual(['- CIV-4', '- CIV-3', '- CIV-1']);
    expect(linearAnswerChunks(h)[2].text).toContain('picked "2" after all');
  });
});

describe("find-rule's GitHub titles copy (CIV-7185)", () => {
  const all = [{ number: 2, title: 'Second', state: 'OPEN' }, { number: 1, title: 'First', state: 'OPEN' }];
  const asked: string[][] = [];
  const github: Gh = async args => {
    asked.push(args);
    return args[0] === 'issue' ? JSON.stringify(all) : JSON.stringify([[
      { number: 3, title: 'Filed a minute ago', state: 'open' }, { number: 1, title: 'First', state: 'closed' }, { number: 4, title: 'A pull request', state: 'open', pull_request: {} },
    ]]);
  };
  const down: Gh = async () => { throw Object.assign(new Error('Command failed: gh api …'), { stderr: 'error connecting to api.github.com\ncheck your internet connection' }); };

  it('fetches every title once, then a bug filed or closed since, without waiting a day', async () => {
    const h = home();
    const start = Date.parse('2026-12-24T09:00:00Z');
    expect(await refreshGithubTitles({ home: h, run: github, now: start })).toBeNull();
    expect(await refreshGithubTitles({ home: h, run: down, now: start + 14 * 60_000 })).toBeNull();
    expect(await refreshGithubTitles({ home: h, run: github, now: start + HOUR })).toBeNull();
    expect(asked.map(a => a[0])).toEqual(['issue', 'api']);
    expect(asked[1].at(-1)).toContain('since=2026-12-24T08:55:00.000Z');
    expect(issueChunks(issuesFile(h)).map(c => `${c.file} ${c.text}`)).toEqual(['#3 Filed a minute ago (open)', '#2 Second (open)', '#1 First (closed)']);
    expect(statSync(issuesFile(h)).mtimeMs).toBe(start + HOUR);
  });

  it('says so when it could not refresh, and keeps the older copy', async () => {
    const h = home();
    expect(await refreshGithubTitles({ home: h, run: down })).toBe('WARNING: GitHub issues were NOT searched. The refresh failed (error connecting to api.github.com) and there is no saved copy.');
    await refreshGithubTitles({ home: h, run: github });
    const warning = await refreshGithubTitles({ home: h, run: down, maxAgeMs: -1 });
    expect(warning).toContain('WARNING: the refresh of GitHub issues failed (error connecting to api.github.com)');
    expect(issueChunks(issuesFile(h))).toHaveLength(2);
  });
});
