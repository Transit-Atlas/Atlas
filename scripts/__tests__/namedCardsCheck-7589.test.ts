import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lastRead, lastReadLines, NAMED_LISTS, type NamedList } from '../audit/namedCardRows';
import { NAMED_CARDS_ISSUE_TITLE, namesMarker, reportedNames, runNamedCardsCheck, type CheckDeps } from '../ops/named-cards-check';
import { ALARM_MARKER, type OneIssueAction } from '../ops/oneIssue';

/** CIV-7589: the route cards kept by name are checked against the live release after every data run. */
const lists: NamedList[] = [
  { list: 'HOURS_ARE_ARRIVALS_ROUTES', kind: 'route', names: new Set(['indigo::6']), file: 'shared/arrivalHourCards.ts' },
  { list: 'LISTS_KEPT_AS_MAIN', kind: 'list', names: new Set(['colts::41|Weekday|amPeak']), file: 'shared/listsKeptAsMain.ts' },
];
const file = (routeId: string, day = 'Weekday') => JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { routeId, routeShortName: routeId, day } }] });

async function run(files: Record<string, string>, openBody?: string | null) {
  const done: Array<{ action: OneIssueAction; title: string; body: string }> = [];
  const deps: CheckDeps = {
    lists,
    read: async key => (key === 'atlas/release.json' ? JSON.stringify({ releaseId: 'release-test', agencyPrefix: 'atlas/releases/release-test/agencies/' })
      : files[/([^/]+)\.json$/.exec(key)![1]] ?? null),
    findIssue: async () => (openBody === undefined ? null : { number: 1, body: openBody }),
    apply: async (action, { title, body }) => { done.push({ action, title, body }); },
  };
  try { return { line: await runNamedCardsCheck(deps), error: '', done }; } catch (e) { return { line: '', error: (e as Error).message, done }; }
}

describe('the names check after each refresh (CIV-7589)', () => {
  it('posts nothing while every name matches, and opens one issue naming a stale one', async () => {
    expect((await run({ indigo: file('6'), colts: file('41') })).done[0].action).toBe('none');
    const { done: [opened] } = await run({ indigo: file('600'), colts: file('41') });
    expect(opened).toMatchObject({ action: 'open', title: NAMED_CARDS_ISSUE_TITLE });
    expect(opened.body).toContain('`indigo::6` (HOURS_ARE_ARRIVALS_ROUTES');
    expect(opened.body).not.toContain('`colts::41');
    expect(reportedNames(opened.body)).toEqual(['indigo::6']);
  });

  it('says nothing twice, updates when the names change, and closes when all match', async () => {
    const body = namesMarker(['indigo::6']);
    expect((await run({ indigo: file('600'), colts: file('41') }, body)).done[0].action).toBe('none');
    expect((await run({ indigo: file('600'), colts: file('42') }, body)).done[0].action).toBe('update');
    expect((await run({ indigo: file('6'), colts: file('41') }, body)).done[0].action).toBe('close');
  });

  it("doesn't report a route that doesn't run that day", async () => {
    const { line, done } = await run({ indigo: file('6'), colts: file('41', 'Sunday') });
    expect(done[0].action).toBe('none');
    expect(line).toContain('1 not running that day');
  });

  it("says the check is incomplete when a file can't be read, still reports the others, and the run fails", async () => {
    const { error, done } = await run({ indigo: file('600') });
    expect(error).toMatch(/INCOMPLETE.*indigo::6.*[Cc]ould not read colts/);
    expect(done[0].action).toBe('open');
    expect(done[0].body).toMatch(/^\*\*This check is incomplete\.\*\*/);
    expect(done[0].body).toContain('- colts: 1 names');
    expect(done[0].body).toContain('`indigo::6` (HOURS_ARE_ARRIVALS_ROUTES');
  });

  it("never looks clean while a file can't be read: it opens the issue with no stale name, and doesn't close one", async () => {
    const first = await run({ indigo: file('6') });
    expect(first.done[0].action).toBe('open');
    expect(first.done[0].body).toContain('Every name that was checked matches');
    expect((await run({ indigo: file('6') }, first.done[0].body)).done[0].action).toBe('none');
    expect((await run({ indigo: file('6'), colts: file('41') }, first.done[0].body)).done[0].action).toBe('close');
    const kept = await run({ indigo: file('6') }, namesMarker(['colts::41|Weekday|amPeak', 'indigo::6']));
    expect(kept.done[0].action).toBe('update');
    expect(reportedNames(kept.done[0].body)).toEqual(['colts::41|Weekday|amPeak', 'not read: colts']);
    expect(kept.done[0].body).toContain('not checked this time: `colts::41|Weekday|amPeak`');
    expect((await run({ indigo: file('6') }, kept.done[0].body)).done[0].action).toBe('none');
  });

  it('keeps names whole in its hidden line, which marks the issue as an alarm', () => {
    const names = ['njt::181::1|A, B --> C|Sunday|midday', 'smat::30::Weekday::amPeak'];
    expect(reportedNames(namesMarker(names))).toEqual(names);
    expect(namesMarker(names)).toMatch(ALARM_MARKER);
    expect(reportedNames(undefined)).toBeNull();
  });

  it('says how many names were last read on each day, and that it checks no timetable', () => {
    const lines = lastReadLines(), names = NAMED_LISTS.reduce((n, l) => n + l.names.size, 0);
    expect(lines[0]).toContain('does not check whether the timetable behind it changed');
    expect(lines.slice(1).reduce((n, l) => n + Number(l.split(': ')[1]), 0)).toBe(names);
    // Every name has a date: one added without its line on the exceptions list has none to give.
    expect(NAMED_LISTS.flatMap(l => [...l.names].filter(name => !lastRead(name, l.list)).map(name => `${l.list} ${name}`))).toEqual([]);
  });

  it('runs after every data run, never inside a refresh, with read-only keys', () => {
    const step = readFileSync('.github/workflows/data-landed-check.yml', 'utf8').split('- name: ').find(s => s.includes('named-cards-check.ts'))!;
    expect(step).toContain('if: ${{ !cancelled() }}');
    expect(step).toContain('secrets.R2_RO_ACCESS_KEY_ID');
    expect(step).not.toContain('secrets.R2_ACCESS_KEY_ID');
    expect(readFileSync('.github/workflows/refresh-feeds.yml', 'utf8')).not.toContain('named-cards-check');
  });
});
