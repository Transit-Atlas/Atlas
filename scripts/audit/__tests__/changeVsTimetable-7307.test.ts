import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipContentKey } from '../../../pipeline/feedPeek';
import { stopLine } from '../card-compare/claimLines';
import { timetableAgency } from '../card-compare/timetableRun';
import { changedLines, changesText, emptyChanges, judgeChanges, judgedNothing } from '../card-timetable/changes';
import { compareLines } from '../card-timetable/closer';
import { readCheckFeed } from '../card-timetable/gtfs';
import type { AgencyTimetable, CardLine } from '../card-timetable/judge';

/**
 * CIV-7307: is a changed card line closer to the timetable? The made-up weekday timetable, read at stop B:
 * route 1 to Harbour every 10 minutes from 6:00 to 8:50, and every 20 from 7:00 to 8:40 PM;
 * route 4 passes stop B twice on each trip, half an hour apart, one trip an hour from 6:05;
 * route 5 files both ways under one direction, each every 20 minutes, ten minutes apart at stop B;
 * route 6's last morning bus ends at stop C, short of Far.
 */
const time = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
interface Trip { id: string; route: string; headsign: string; calls: [string, number][] }
const run = (id: string, route: string, headsign: string, stops: string[], minutes: number[]): Trip => ({ id, route, headsign, calls: stops.map((s, i) => [s, minutes[i]]) });
const morning = Array.from({ length: 18 }, (_, i) => 360 + i * 10), evening = [1140, 1160, 1180, 1200, 1220, 1240];
const trips: Trip[] = [
  ...[...morning, ...evening].map(t => run(`a${t}`, 'r1', 'Harbour', ['A', 'B', 'C'], [t - 5, t, t + 5])),
  ...[360, 420, 480].map(t => run(`l${t}`, 'r4', 'Loop', ['A', 'B', 'C', 'B', 'D'], [t, t + 5, t + 20, t + 35, t + 40])),
  ...Array.from({ length: 9 }, (_, i) => 360 + i * 20).flatMap(t => [
    run(`o${t}`, 'r5', 'Harbour', ['A', 'B', 'C'], [t, t + 5, t + 10]), run(`h${t}`, 'r5', 'Depot', ['C', 'B', 'A'], [t + 10, t + 15, t + 20]),
  ]),
  ...[360, 380, 400].map(t => run(`f${t}`, 'r6', 'Far', ['A', 'B', 'C', 'D'], [t, t + 5, t + 10, t + 15])),
  run('short', 'r6', 'Far', ['A', 'B', 'C'], [420, 425, 430]),
];
async function zip(): Promise<Buffer> {
  const z = new JSZip();
  z.file('routes.txt', `route_id,route_short_name,route_long_name\n${['1', '4', '5', '6'].map(n => `r${n},${n},Route ${n}`).join('\n')}\n`);
  z.file('stops.txt', 'stop_id,stop_name\nA,Depot\nB,Middle\nC,Harbour\nD,Far\n');
  z.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20261231\n');
  z.file('trips.txt', `route_id,service_id,trip_id,direction_id,trip_headsign\n${trips.map(t => `${t.route},wk,${t.id},0,${t.headsign}`).join('\n')}\n`);
  z.file('stop_times.txt', `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.flatMap(t => t.calls.map(([stop, m], i) => `${t.id},${time(m)},${time(m)},${stop},${i + 1}`)).join('\n')}\n`);
  return z.generateAsync({ type: 'nodebuffer' });
}

let buffer: Buffer;
let timetable: AgencyTimetable;
beforeAll(async () => {
  buffer = await zip();
  timetable = { feed: await readCheckFeed(buffer, new Set(['B', 'C'])), releaseDate: '20260601', publishedRouteIds: new Set(['r1', 'r4', 'r5', 'r6']) };
});

const line = (words: string, over: Partial<CardLine> = {}): CardLine => ({
  day: 'Weekday', period: 'amPeak', routeId: 'r1', route: '1', directionId: 0, line: 'row', label: 'to Harbour', headsign: 'Harbour', words, stop: 'B', ownStop: true, alone: true, ...over,
});
const compare = (before: string, after: string, over: Partial<CardLine> = {}) => compareLines(timetable, line(before, over), line(after, over));

describe('closer, the same or further', () => {
  it('reports a planted mistake as further, and its repair as closer', () => {
    expect(compare('every 10 min', 'every 30 min')).toEqual({ change: 'further', note: 'no longer agrees' });
    expect(compare('every 30 min', 'every 10 min')).toEqual({ change: 'closer', note: 'now agrees' });
    expect(compare('every 10 min', 'about every 10 min').change).toBe('same');
  });

  it('measures two lines that both pass or both fail', () => {
    expect(compare('every 10 min', 'every 11 min')).toEqual({ change: 'further', note: 'wait further off' });
    expect(compare('every 30 min', 'every 20 min')).toMatchObject({ change: 'closer' });
    expect(compare('every 20 min until 8:40 PM', 'every 20 min until 8:42 PM', { period: 'evening' })).toEqual({ change: 'further', note: 'last bus further off' });
  });

  it('judges trip counts, clock times and "no trips"', () => {
    expect(compare('18 trips from 6–9 AM', '17 trips from 6–9 AM').change).toBe('further');
    expect(compare('every 20 min', 'every 20 min until 8:40 PM', { period: 'evening' }).change).toBe('closer');
    const card = line('no trips', { line: 'card', directionId: null, headsign: null, stop: null, label: '' });
    expect(compareLines(timetable, null, card)).toEqual({ change: 'further', note: 'a new line that disagrees' });
    expect(compareLines(timetable, line('every 10 min'), null)).toMatchObject({ change: 'further', note: 'a line was removed where buses run' });
  });

  it('never counts a line it cannot judge as fine', () => {
    expect(compare('every 30 min', 'every so often')).toEqual({ change: 'notChecked', note: 'new words: words the check cannot read', lost: true });
    expect(compare('every 10 min', 'every 12 min', { stop: null }).change).toBe('notChecked');
    // The old words can't be judged, but the new ones can: a wrong count behind "Irregular" is named.
    expect(compare('every so often', 'every 10 min')).toMatchObject({ change: 'notChecked', note: 'old words: words the check cannot read; the new words agree' });
    expect(compare('every so often', 'every 30 min')).toMatchObject({ change: 'notChecked', note: 'old words: words the check cannot read; the new words disagree' });
    expect(compareLines(timetable, line('every 10 min'), line('every 10 min', { stop: 'C' }))).toMatchObject({ change: 'notChecked' });
  });
});

describe('what fooled earlier checks', () => {
  const loop = { routeId: 'r4', route: '4', headsign: 'Loop' };
  const bothWays = { routeId: 'r5', route: '5' };

  it('does not decide on its own whether a bus passing a stop twice counts twice', () => {
    expect(compare('every 60 min', 'every 30 min', loop)).toMatchObject({ change: 'notChecked', note: expect.stringContaining('twice') });
    expect(compare('every 60 min', 'every 120 min', loop).change).toBe('further');
  });

  it('keeps a row to its own destination where both ways are filed under one direction', () => {
    expect(timetable.feed.twoWay).toEqual(new Set(['r5|0']));
    expect(compare('every 20 min', 'every 10 min', bothWays).change).toBe('further');
    expect(compare('every 20 min', 'every 10 min', { ...bothWays, headsign: null })).toMatchObject({ change: 'notChecked', note: expect.stringContaining('both ways') });
  });

  it('reads a stop at that stop, so a last bus that stops short of it is not counted there', () => {
    const at = { routeId: 'r6', route: '6', headsign: 'Far', stop: 'C', stopCard: true as const, directionId: null, alone: false };
    expect(compare('3 trips from 6:10–6:50 AM', '4 trips from 6:10–7:10 AM', at).change).toBe('further');
  });
});

describe('the changed lines of two builds', () => {
  it('takes only words that differ, counts them by agency and kind of words, and lists every further one', () => {
    const before = [line('every 10 min'), line('every 20 min until 8:40 PM', { period: 'evening' })];
    const after = [line('every 30 min'), line('every 20 min until 8:40 PM', { period: 'evening' })];
    const report = emptyChanges();
    judgeChanges(report, 'somewhere', timetable, changedLines(before, after));
    expect(report.total).toEqual({ closer: 0, same: 0, further: 1, notChecked: 0 });
    expect(report.byAgency.somewhere.further).toBe(1);
    expect(report.byKind.wait.further).toBe(1);
    expect(report.further).toEqual([{ agency: 'somewhere', where: 'route card, route 1, Weekday, amPeak, to Harbour', before: 'every 10 min', after: 'every 30 min', note: 'no longer agrees' }]);
    expect(changesText(report)).toContain('every 30 min');
    expect(judgedNothing(report)).toBeNull();
  });

  it('fails a run that judged nothing', () => {
    const report = emptyChanges();
    expect(judgedNothing(report)).toBe('Nothing was judged: no changed line was found.');
    judgeChanges(report, 'somewhere', timetable, changedLines([line('every 30 min')], [line('every so often')]));
    expect(report.total.notChecked).toBe(1);
    expect(judgedNothing(report)).toBe('Nothing was judged: all 1 changed lines went unchecked.');
  });

  it("reads a stop card row in the card's words", () => {
    expect(stopLine('1|Weekday|amPeak|Harbour', 'B', { figure: 10, words: 'every 10 min' }, ['r1'])).toMatchObject({ words: 'every 10 min', headsign: 'Harbour', stop: 'B', directionId: null, alone: false });
    expect(stopLine('1|Weekday|amPeak|Harbour (2)', 'B', { figure: 12, words: 'every 5–12 min' }, ['r1'])).toMatchObject({ words: 'every 5–12 min', headsign: 'Harbour' });
    expect(stopLine('1|Weekday|amPeak|(route list)', 'B', { figure: null, words: 'Irregular' }, ['r1'])).toMatchObject({ words: 'Irregular', headsign: null, alone: true });
  });
});

describe('from two builds on disk to the report', () => {
  const root = mkdtempSync(join(tmpdir(), 'civ-7307-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const side = (name: string, lines: CardLine[], feed: string) => {
    const data = join(root, name);
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, 'made-up.json'), JSON.stringify({ builtFrom: { feed } }));
    writeFileSync(join(data, 'claims.gz'), gzipSync(JSON.stringify({ lines, routeIds: ['r1'] })));
    return { claims: join(data, 'claims.gz'), data };
  };
  const judged = async (afterFeed: string) => {
    mkdirSync(join(root, 'config/agencies'), { recursive: true });
    writeFileSync(join(root, 'config/agencies/made-up.json'), JSON.stringify({ slug: 'made-up' }));
    writeFileSync(join(root, 'made-up.zip'), buffer);
    const report = emptyChanges();
    const stopRow = stopLine('1|Weekday|amPeak|Harbour', 'B', { figure: 10, words: 'every 10 min' }, ['r1']);
    await timetableAgency(report, {
      root, slug: 'made-up', zips: root, releaseDate: '20260601',
      before: side('before', [stopRow], zipContentKey(buffer)), after: side('after', [{ ...stopRow, words: 'every 30 min' }], afterFeed),
    });
    return report;
  };

  it('catches the planted mistake', async () => {
    expect((await judged(zipContentKey(buffer))).total).toEqual({ closer: 0, same: 0, further: 1, notChecked: 0 });
  });

  it('counts lines from two different timetables as not checked', async () => {
    const report = await judged('another');
    expect(report.total.notChecked).toBe(1);
    expect(judgedNothing(report)).not.toBeNull();
  });
});
