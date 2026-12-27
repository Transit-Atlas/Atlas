/**
 * CIV-7185: the Cause: and Scope: lines on bugs, through a fake GitHub and a fake Linear. No real bug is touched.
 */
import { describe, expect, it } from 'vitest';
import { CAUSE_GROUPS, causeAnswer, causeFlagLines, parseCauseLines, parseCauseQuery, parseSorted, THIRD_BUG_EXCEPTION } from '../ops/bugCause';
import { fetchCauseBugs } from '../ops/bugCauseFetch';
import type { Gh } from '../ops/findRuleFresh';
import { problemMarker } from '../ops/health-check';
import { ALARM_MARKER } from '../ops/oneIssue';
import { failedMarker } from '../ops/tell-quiet-failures';
import { downMarker } from '../ops/uptime-check';

const NOW = new Date('2027-01-10T17:00:00Z');
const THIRD = "This is bug 3 with this cause. Don't build a fix for it alone. Send Strategy the list.";
const CAUSE = 'Cause: own buses · zebra.ts:countStripes · counts at a stop the evening buses skip';
const SCOPE = 'Scope: one agency (SEPTA) · route card rows · 0 outside';

const issue = (number: number, body: string, over: object = {}) => ({ number, title: `Zebra bug ${number}`, body, state: 'open', state_reason: null, created_at: '2027-01-02T15:00:00Z', closed_at: null, ...over });
const fixed = { state: 'closed', state_reason: 'completed', closed_at: '2027-01-05T15:00:00Z' };
const node = (identifier: string, description: string, over: object = {}) => ({ identifier, title: `Zebra item ${identifier}`, description, createdAt: '2027-01-03T15:00:00Z', completedAt: null, canceledAt: null, state: { type: 'backlog' }, labels: { nodes: [{ name: 'Bug' }] }, attachments: { nodes: [] }, ...over });

const github = (...issues: object[]): Gh => async () => JSON.stringify([issues]);
const linear = (...nodes: object[]) => (async () => new Response(JSON.stringify({ data: { issues: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } }))) as unknown as typeof fetch;
const offlineGh: Gh = async () => { throw Object.assign(new Error('Command failed'), { stderr: 'error connecting to api.github.com' }); };
const offlineFetch = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
const fetchBugs = (run: Gh, fetchImpl: typeof fetch) => fetchCauseBugs({ run, fetchImpl, key: () => 'lin_api_FAKE_TEST_KEY_0000' });

async function ask(query: string, run: Gh, fetchImpl: typeof fetch = linear(), self: string | null = null): Promise<string[]> {
  const { bugs, failures } = await fetchBugs(run, fetchImpl);
  return causeAnswer(bugs, parseCauseQuery(query)!, { failures, self, now: NOW }).lines;
}

describe('the Cause: and Scope: lines', () => {
  it('reads them as typed, bold, with code marks or a full path', () => {
    const want = { cause: { traced: true, group: 'own buses', place: { file: 'shared/zebra.ts', fn: 'countStripes' }, words: 'wrong stop' }, scope: 'one route · a row · 0 outside' };
    expect(parseCauseLines('What happened.\n\nCause: own buses · shared/zebra.ts:countStripes · wrong stop\nScope: one route · a row · 0 outside')).toEqual(want);
    expect(parseCauseLines('* **Cause:** Own buses · `shared/zebra.ts:countStripes()` · wrong stop\n* **Scope:** one route · a row · 0 outside')).toEqual(want);
  });

  it('takes the traced cause over "not traced", and never reads prose as the line', () => {
    expect(parseCauseLines('Cause: not traced').cause).toEqual({ traced: false });
    expect(parseCauseLines(`${CAUSE}\n\nCause: not traced`).cause).toMatchObject({ traced: true });
    expect(parseCauseLines(`Cause: not traced\n${CAUSE}`).cause).toMatchObject({ traced: true });
    expect(parseCauseLines('**Cause:** the count in `zebra.ts` skips a stop.')).toEqual({ cause: null, scope: null });
  });
});

describe('find-rule --cause', () => {
  it('prints the message at the third bug with one cause, and not for another function', async () => {
    const two = github(issue(1, CAUSE), issue(2, `${CAUSE}\n${SCOPE}`, fixed), issue(9, 'Cause: own buses · zebra.ts:drawStripes · x'));
    const lines = await ask('own buses · zebra.ts:countStripes', two);
    expect(lines[0]).toBe('2 bugs with this cause: own buses · zebra.ts:countStripes (1 open, 1 fixed)');
    expect(lines).toContain(THIRD);
    expect(lines).toContain(THIRD_BUG_EXCEPTION);
    expect((await ask('zebra.ts:drawStripes', two)).join('\n')).not.toContain('This is bug');
    expect((await ask('zebra.ts:countStripes', github(issue(1, CAUSE)))).join('\n')).not.toContain('This is bug');
  });

  it('counts the bug being worked on once when it is already filed', async () => {
    const three = github(issue(1, CAUSE), issue(2, CAUSE), issue(3, CAUSE));
    expect(await ask('own buses · zebra.ts:countStripes', three, linear(), '#3')).toContain(THIRD);
    expect((await ask('own buses · zebra.ts:countStripes', github(issue(1, CAUSE), issue(3, CAUSE)), linear(), '#3')).join('\n')).not.toContain('This is bug');
  });

  it('counts only open and fixed bugs of one group from the last 90 days', async () => {
    const closedAs = (state_reason: string) => ({ ...fixed, state_reason });
    for (const other of [issue(2, CAUSE, closedAs('not_planned')), issue(2, CAUSE, closedAs('duplicate')), issue(2, CAUSE, { created_at: '2026-10-01T15:00:00Z' }), issue(2, CAUSE.replace('own buses', 'words'))]) {
      const lines = await ask('zebra.ts:countStripes', github(issue(1, CAUSE), other));
      expect(lines[0]).toContain('2 bugs with this cause');
      expect(lines.join('\n')).not.toContain('This is bug');
    }
  });

  it('prints the cause and scope of a fixed bug together, or that no scope was recorded', async () => {
    expect((await ask('zebra.ts:countStripes', github(issue(2, `${CAUSE}\n${SCOPE}`, fixed)))).slice(1)).toEqual([
      '#2 · fixed Jan 5 · own buses · zebra.ts:countStripes · Zebra bug 2',
      `   ${SCOPE}`,
    ]);
    expect((await ask('zebra.ts:countStripes', github(issue(1, CAUSE)))).at(-1)).toBe('   Scope: not recorded');
  });

  it('finds a bug filed a minute earlier, in either tracker, and one in both only once', async () => {
    const minuteAgo = new Date(NOW.getTime() - 60_000).toISOString();
    expect(await ask('zebra.ts:countStripes', github(), linear(node('CIV-5', CAUSE, { createdAt: minuteAgo })))).toContain('CIV-5 · open since Jan 10 · own buses · zebra.ts:countStripes · Zebra item CIV-5');
    expect((await ask('zebra.ts:countStripes', github(issue(7, CAUSE, { created_at: minuteAgo }))))[1]).toContain('#7 · open since Jan 10');
    const twin = node('CIV-6', 'See Transit-Atlas/Atlas-Internal#7', { attachments: { nodes: [{ url: 'https://github.com/Transit-Atlas/Atlas-Internal/issues/7' }] } });
    const both = await ask('zebra.ts:countStripes', github(issue(7, CAUSE)), linear(twin));
    expect(both[0]).toContain('1 bug with this cause');
    expect(both[1]).toContain('#7 / CIV-6');
  });

  it('says it could not check when the network is off, and never that there are none', async () => {
    const off = await ask('zebra.ts:countStripes', offlineGh, offlineFetch);
    expect(off).toEqual([
      expect.stringContaining("WARNING: couldn't check"), expect.stringContaining("WARNING: couldn't check"),
      "Couldn't check for earlier bugs with this cause: zebra.ts:countStripes. Try again before you build.",
    ]);
    const half = await ask('zebra.ts:countStripes', offlineGh, linear());
    expect(half.join('\n')).toContain("couldn't check GitHub (error connecting to api.github.com)");
    expect([...off, ...half].join('\n')).not.toContain('No earlier bugs');
    expect(await ask('zebra.ts:countStripes', github())).toEqual(['No earlier bugs with this cause: zebra.ts:countStripes.']);
  });

  it('shows bugs sorted from their titles as background, never counted', () => {
    const sorted = parseSorted('# id\tgroup\n#11\town buses\nCIV-12\tfeed\n#13\town buses\n');
    const { lines, found } = causeAnswer([], parseCauseQuery('own buses · zebra.ts:countStripes')!, { sorted, now: NOW });
    expect(found).toBe(0);
    expect(lines.at(-1)).toBe('Background only, sorted from the title, not traced, not counted: 2 older bugs (#11 own buses, #13 own buses)');
  });

  it('takes only a known group and a file with a function', () => {
    for (const g of Object.keys(CAUSE_GROUPS)) expect(parseCauseQuery(`${g} · zebra.ts:x`)?.group).toBe(g);
    expect(parseCauseQuery('stripes · zebra.ts:x')).toBeNull();
    expect(parseCauseQuery('zebra.ts')).toBeNull();
  });
});

describe('npm run flags: bugs closed as fixed without a traced cause', () => {
  it('lists one with no line and one "not traced", and leaves out the rest', async () => {
    const run = github(
      issue(1, 'No line here.', fixed), issue(2, 'Cause: not traced', fixed), issue(3, CAUSE, fixed), issue(4, 'Open, no line.'),
      issue(5, 'Not planned.', { ...fixed, state_reason: 'not_planned' }), issue(6, 'Closed before the rule.', { ...fixed, closed_at: '2026-12-24T15:00:00Z' }),
      issue(8, `Part of Atlas is down.\n${downMarker(['site'])}`, fixed),
    );
    const { bugs, failures } = await fetchBugs(run, linear(node('CIV-9', '', { state: { type: 'completed' }, completedAt: '2027-01-04T15:00:00Z' })));
    expect(causeFlagLines(bugs, failures, NOW)).toEqual([
      'Bugs closed as fixed without a traced Cause: line (3):',
      '#1 · fixed Jan 5 · no Cause: line · Zebra bug 1',
      '#2 · fixed Jan 5 · Cause: not traced · Zebra bug 2',
      'CIV-9 · fixed Jan 4 · no Cause: line · Zebra item CIV-9',
    ]);
  });

  it('never says none when it could not look', async () => {
    const { bugs, failures } = await fetchBugs(offlineGh, offlineFetch);
    expect(causeFlagLines(bugs, failures, NOW).at(-1)).toBe("Couldn't check every bug for its Cause: line.");
  });

  it("knows the alarms' own issues", () => {
    for (const marker of [downMarker(['x']), problemMarker(['x']), failedMarker(['x'])]) expect(marker).toMatch(ALARM_MARKER);
  });
});
