/**
 * CIV-7185 part 1: find-rule searches the titles of Linear bugs, and says so when it couldn't refresh them. Fake key, fake Linear.
 */
import { existsSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { linearBugChunks, linearBugsFile, loadChunks, runLines } from '../ops/findRule';
import { refreshLinearBugs } from '../ops/findRuleBugs';

const FAKE_KEY = 'lin_api_FAKE_TEST_KEY_0000';
const pages = [
  [{ identifier: 'CIV-1', title: 'Zebra Line stop card reads every 5 min', state: { name: 'Backlog' } }],
  [{ identifier: 'CIV-2', title: 'Zebra Line map colour', state: { name: 'Done' } }],
];
const fakeLinear = (async (_url: string, init: RequestInit) => {
  const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: { after: string | null } };
  // Open and closed alike: the only filters are the team and the label, and archived items count.
  expect(query).toContain('includeArchived: true');
  expect(query).not.toContain('state: { type');
  const i = variables.after ? 1 : 0;
  return new Response(JSON.stringify({ data: { issues: { nodes: pages[i], pageInfo: { hasNextPage: i === 0, endCursor: 'c1' } } } }));
}) as unknown as typeof fetch;
const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
const key = () => FAKE_KEY;
const none = (q: string) => `No rule, value or past answer found for "${q}". Try fewer or other words; if it isn't written down, ask (and log the answer).`;
const temp = (name: string) => mkdtempSync(join(tmpdir(), `find-rule-bugs-${name}-`));

describe("find-rule's Linear bugs (CIV-7185)", () => {
  it('finds open and closed bugs by title, each with its CIV number and status', async () => {
    const home = temp('home');
    expect(await refreshLinearBugs({ home, key, fetchImpl: fakeLinear })).toBeNull();
    expect(readFileSync(linearBugsFile(home), 'utf8')).not.toContain(FAKE_KEY);
    expect(runLines(loadChunks(temp('repo'), home), 'zebra line', 8, null)).toEqual([
      none('zebra line'),
      'Linear bugs, open and closed (2):',
      'CIV-1  [bugs]  Zebra Line stop card reads every 5 min (Backlog)',
      'CIV-2  [bugs]  Zebra Line map colour (Done)',
    ]);
  });

  it('is what the find-rule command runs, before it reads its sources', () => {
    const command = readFileSync(join(import.meta.dirname, '../ops/find-rule.ts'), 'utf8');
    expect(command).toMatch(/bugsWarning = await refreshLinearBugs\(\);[\s\S]*runLines\(loadChunks\(repo\), query, limit, bugsWarning\)/);
  });

  it('refreshes a copy over 15 minutes old and leaves a newer one', async () => {
    const home = temp('home');
    await refreshLinearBugs({ home, key, fetchImpl: fakeLinear });
    const written = statSync(linearBugsFile(home)).mtimeMs;
    expect(await refreshLinearBugs({ home, key, fetchImpl: down, now: written + 14 * 60_000 })).toBeNull();
    expect(await refreshLinearBugs({ home, key, fetchImpl: down, now: written + 16 * 60_000 })).toContain('failed');
  });

  it('warns above the results when the refresh fails, and keeps the older copy', async () => {
    const home = temp('home');
    await refreshLinearBugs({ home, key, fetchImpl: fakeLinear });
    const old = new Date(Date.now() - 3 * 3600_000);
    utimesSync(linearBugsFile(home), old, old);
    for (const [fetchImpl, k, why] of [[down, key, 'Linear answered 503'], [fakeLinear, () => null, 'no Linear key']] as const) {
      const warning = await refreshLinearBugs({ home, key: k, fetchImpl });
      expect(warning).toContain(`WARNING: the refresh of Linear bugs failed (${why}`);
      expect(runLines(loadChunks(temp('repo'), home), 'zebra colour', 8, warning)).toEqual([warning, none('zebra colour'), 'Linear bugs, open and closed (1):', 'CIV-2  [bugs]  Zebra Line map colour (Done)']);
    }
  });

  it('says the bugs were not searched when there is no copy at all, even with nothing found', async () => {
    const home = temp('home');
    const empty = (async () => new Response(JSON.stringify({ data: { issues: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } }))) as unknown as typeof fetch;
    const warning = await refreshLinearBugs({ home, key, fetchImpl: empty });
    expect(warning).toContain('Linear bugs were NOT searched');
    expect(existsSync(linearBugsFile(home))).toBe(false);
    // Never "none match" when it couldn't look.
    expect(runLines([], 'zebra', 8, warning)).toEqual([warning, none('zebra')]);
  });

  it('finds a name written with a hyphen', () => {
    const bug = { kind: 'bugs', file: 'CIV-3', line: 0, text: 'Bee-Line 1 stop card (Backlog)' } as const;
    expect(runLines([bug], 'Bee-Line', 8, null)).toEqual([none('Bee-Line'), 'Linear bugs, open and closed (1):', 'CIV-3  [bugs]  Bee-Line 1 stop card (Backlog)']);
  });

  it('lists a bug even when more rules match the same words than a run shows', () => {
    const rules = Array.from({ length: 12 }, (_, i) => ({ kind: 'rules', file: 'rules.md', line: i + 1, text: 'Zebra Line rule' }) as const);
    const lines = runLines([...rules, { kind: 'bugs', file: 'CIV-1', line: 0, text: 'Zebra Line stop card (Done)' }], 'zebra line', 8, null);
    expect(lines).toHaveLength(10);
    expect(lines.at(-1)).toBe('CIV-1  [bugs]  Zebra Line stop card (Done)');
  });

  it('deletes a damaged copy, so the next run fetches it again', async () => {
    const home = temp('home');
    await refreshLinearBugs({ home, key, fetchImpl: fakeLinear });
    writeFileSync(linearBugsFile(home), '[{"identifier":"CIV-1","ti');
    expect(linearBugChunks(home)).toEqual([]);
    expect(existsSync(linearBugsFile(home))).toBe(false);
  });
});
