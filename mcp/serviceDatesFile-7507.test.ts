/**
 * CIV-7507: the table of what each date runs is an extra. When its archive can't be read, or never answers, the release files still go
 * up, the log says so, an agency keeps the dates it had, and with none the answers say Atlas can't tell.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { carryServiceDates, madeFromOf, makeServiceDates, readDates, sendServiceDates, tableCode, type Archive, type DatesFrom } from './serviceDatesFile';
import { splitPaths } from '../shared/mcpSplitStore';
import { dateServiceOf, type AgencyServiceDates, type ServiceDateTable } from '../shared/serviceDates';

const TODAY = '20261225';
let out = '', routes = '', fromFile = '', log: string[] = [], sent: ServiceDateTable[] = [];
const put = (file: string, value: unknown) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'dates-')); out = join(dir, 'out'); routes = join(dir, 'routes'); fromFile = join(dir, 'from.json'); log = []; sent = [];
  put(join(out, splitPaths.timetableIndex('kingston')), { referenceDate: '20261223', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: 'Sunday' }, routes: [['r501', '501']] });
  put(join(routes, 'kingston.json'), { builtFrom: { feed: 'abc' } });
});
const READ = { Weekday: '20261221', Saturday: '20261226', Sunday: '20261227' };
const kingston = (JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: Array<{ slug: string }> }).agencies.find(a => a.slug === 'kingston')!;
const KEY = madeFromOf(['abc'], READ, kingston, tableCode());
const entry = (dates: number): AgencyServiceDates => ({ madeFrom: KEY, routes: [], patterns: [null], dates: Array.from({ length: dates }, () => 0) });
const table = (from: string, a: AgencyServiceDates): ServiceDateTable => ({ from, days: 30, agencies: { kingston: a } });
const carry = (earlier: () => Promise<ServiceDateTable | null> = async () => null) => carryServiceDates(out, routes, ['kingston'], 'release-x', earlier, { fromFile, today: TODAY, log: l => log.push(l) });
const send = async (archive: Partial<Archive>, had: ServiceDateTable | null = null, maxMs = 5000) => {
  await carry();
  return sendServiceDates(JSON.parse(readFileSync(fromFile, 'utf8')) as DatesFrom, async () => had, async text => { sent.push(JSON.parse(text) as ServiceDateTable); }, maxMs, { archive: { read: async () => null, list: async () => [], ...archive }, today: TODAY, log: l => log.push(l) });
};
const never = () => new Promise<never>(() => {});

it('reads each day type\'s date from the week and weekday the index names', () =>
  expect(readDates({ referenceDate: '20261223', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: null } })).toEqual({ Weekday: '20261221', Saturday: '20261226' }));

describe('the release files\' half', () => {
  it('writes down what each table entry is made from, and reads no archive', async () => {
    expect(await carry()).toEqual({ kept: 0, of: 1 });
    expect(JSON.parse(readFileSync(fromFile, 'utf8'))).toEqual({ releaseId: 'release-x', agencies: { kingston: { madeFrom: KEY, feeds: ['abc'], read: READ, routes: [['r501', '501']] } } });
    expect(JSON.parse(readFileSync(join(out, splitPaths.serviceDates), 'utf8'))).toEqual({ from: '20261224', days: 30, agencies: {} });
  });
  it('carries over the live table\'s entry, moved on to yesterday, and drops one made from another timetable', async () => {
    await carry(async () => table('20261222', entry(5)));
    expect(JSON.parse(readFileSync(join(out, splitPaths.serviceDates), 'utf8'))).toEqual(table('20261224', entry(3)));
    expect(await carry(async () => table('20261222', { ...entry(5), madeFrom: 'older' }))).toMatchObject({ kept: 0 });
  });
  it('makes an entry again after a change to its timetable, dates, settings or the table\'s own code', () => {
    const others = [
      madeFromOf(['new'], READ, kingston, tableCode()), madeFromOf(['abc'], { ...READ, Weekday: '20261228' }, kingston, tableCode()),
      madeFromOf(['abc'], READ, { ...kingston, excludeRouteShortNames: ['501'] }, tableCode()), madeFromOf(['abc'], READ, { ...kingston, supplementalIdPrefixes: { x: 'rail:' } }, tableCode()),
      madeFromOf(['abc'], READ, kingston, tableCode(file => `${file} fixed`)),
    ];
    expect(new Set([KEY, ...others]).size).toBe(others.length + 1);
    // A setting the table doesn't read changes nothing.
    expect(madeFromOf(['abc'], READ, { ...kingston, refStopOverrides: {} } as never, tableCode())).toBe(KEY);
  });
  it('the live table failing: said in the log, never thrown', async () => {
    expect(await carry(async () => { throw new Error('no pointer'); })).toBeNull();
    expect(log).toEqual(['::warning::Service dates: none carried over (no pointer).']);
  });
});

describe('the table\'s own step', () => {
  it('an archive that never answers: stopped at its time limit, said, and nothing sent', async () => {
    expect(await send({ list: never, read: never }, null, 20)).toMatchObject({ agencies: 0, without: 1, late: true });
    expect(log.join('\n')).toContain('::warning::Service dates: 1 agencies not made, the time allowed ran out: kingston');
    expect(log.at(-1)).toContain('no table this time');
    expect(sent).toEqual([]);
  });
  it('an archive that can\'t be read keeps the dates an agency had', async () => {
    expect(await send({ list: async () => { throw new Error('no answer'); } }, table('20261222', entry(5)))).toMatchObject({ agencies: 1, keptOld: 1, without: 0 });
    expect(log.join('\n')).toContain('not made, failed: no answer: kingston');
    expect(sent).toEqual([table('20261224', entry(3))]);
    expect(dateServiceOf(sent[0], 'kingston', TODAY).kind).toBe('none');
    // Past the dates it had, it can't tell.
    expect(dateServiceOf(sent[0], 'kingston', '20261227').kind).toBe('unknown');
  });
  it('dates kept because the time ran out answer to their own last date, 28 days on, and the next day it can\'t tell', async () => {
    // Made on December 25 from yesterday's date on: December 24 to January 22. Every run since has run out of time.
    const made = table('20261224', { ...entry(30), patterns: [{ day: 0 }] });
    const late = async (today: string) => {
      await carryServiceDates(out, routes, ['kingston'], 'release-x', async () => made, { fromFile, today, log: () => {} });
      await sendServiceDates(JSON.parse(readFileSync(fromFile, 'utf8')) as DatesFrom, async () => made, async text => { sent.push(JSON.parse(text) as ServiceDateTable); }, 20, { archive: { read: never, list: never }, today, log: () => {} });
      return dateServiceOf(sent.at(-1) ?? null, 'kingston', today).kind;
    };
    expect(await late('20270122')).toBe('runs');
    expect(await late('20270123')).toBe('unknown');
    // The table itself left where it was, with no job at all since: the same edge.
    expect(dateServiceOf(made, 'kingston', '20270122').kind).toBe('runs');
    expect(dateServiceOf(made, 'kingston', '20270123').kind).toBe('unknown');
  });
  it('a timetable the archive no longer has: said, and the answer can\'t tell', async () => {
    expect(await send({})).toMatchObject({ agencies: 0, without: 1, faults: 1 }); // faults make the step fail, so the daily job opens its issue
    expect(log.join('\n')).toContain('the timetable it was built from is not in the archive: kingston');
    expect(dateServiceOf(null, 'kingston', TODAY).kind).toBe('unknown');
  });
  it('CIV-7929: an ended timetable kept by an approved pin is never archived: named, and not a fault while it is the one on record', async () => {
    const from: DatesFrom = { releaseId: 'x', agencies: { rockford: { madeFrom: 'x', feeds: ['abc'], read: READ, routes: [] } } };
    const pin = { feedVersion: 'S1', feedExpiry: '20261010' };
    const run = async (onRecord: { lastFeedVersion: string; lastFeedExpiry: string }, archive: Partial<Archive> = {}) => {
      const { report, failed } = await makeServiceDates(from, null, 5000, { read: async () => null, list: async () => [], ...archive }, TODAY, new Map([['rockford', { slug: 'rockford', expiredFeedPin: pin, ...onRecord }]]));
      return [report.without, report.faults, failed.rockford];
    };
    const approved = { lastFeedVersion: 'S1', lastFeedExpiry: '20261010' };
    expect(await run(approved)).toEqual([1, 0, expect.stringContaining('kept by an approved pin')]);
    // Another timetable since, with the pin left behind: a missing file is a fault again. So is an archive that doesn't answer.
    expect(await run({ lastFeedVersion: 'S2', lastFeedExpiry: '20270630' })).toEqual([1, 1, expect.stringContaining('not in the archive')]);
    expect(await run(approved, { list: async () => { throw new Error('no answer'); } })).toEqual([1, 1, expect.stringContaining('no answer')]);
  });
  it('an entry with enough dates left isn\'t made again', async () => {
    expect(await send({ list: async () => { throw new Error('read'); } }, table('20261224', entry(30)))).toMatchObject({ agencies: 1, made: 0, archiveReads: 0, keptOld: 0 });
  });
  it('nothing to make it from, or a failure to send: said, never thrown', async () => {
    const say = { log: (l: string) => log.push(l), today: TODAY };
    expect(await sendServiceDates(null, async () => null, async () => {}, 20, say)).toBeNull();
    expect(await sendServiceDates({ releaseId: 'x', agencies: { kingston: { madeFrom: KEY, feeds: ['abc'], read: READ, routes: [] } } }, async () => table('20261224', entry(30)), async () => { throw new Error('refused'); }, 20, say)).toBeNull();
    expect(log.filter(l => l.startsWith('::warning::') && l.includes('no table this time'))).toHaveLength(2);
  });
});
