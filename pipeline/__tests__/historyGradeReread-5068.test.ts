/**
 * CIV-5068 (Atlas#2355): route_history's olderReading named saves the CIV-4851 grade re-read had already set to the map's
 * grade (Brampton 1, Dec 2026: every 37 min Evening, like today's row). build-history now leaves olderReading off a v1 save
 * the re-read marked or listed, while it still holds the re-read's values.
 */
import { describe, expect, it } from 'vitest';
import { isGradeReread, loadGradeRereadList } from '../historyGradeReread';
import { GRADE_REREAD_FIELD, REREAD_TICKET, rereadBody } from '../historyV1Reread';
import { buildRouteSnapshots, newBuildReport, type Candidate } from '../historyV2Build';

const row = (dir: number, evening: number) => ({ properties: { routeShortName: '1', routeId: '1', directionId: dir, day: 'Weekday', routeFilterHeadwayByPeriod: { evening }, headwayByPeriod: { evening } } });

describe('isGradeReread (CIV-5068)', () => {
  const list = { 'history/s/1/20261220.json': { evening: 37, overnight: null } };
  it('counts a save carrying the mark, wherever it is', () => {
    expect(isGradeReread('history/s/9/1.json', { [GRADE_REREAD_FIELD]: REREAD_TICKET }, {})).toBe(true);
  });
  it('counts a listed save only while it holds the listed values (a missing period reads as none)', () => {
    expect(isGradeReread('history/s/1/20261220.json', { headwayByPeriod: { evening: 37 } }, list)).toBe(true);
    expect(isGradeReread('history/s/1/20261220.json', { headwayByPeriod: { evening: 20 } }, list)).toBe(false);
    expect(isGradeReread('history/s/1/20161030.json', { headwayByPeriod: { evening: 37 } }, list)).toBe(false);
  });
  it('the checked-in list names Brampton 1 Dec 2026 with Evening every 37, and none of its other saves', () => {
    const saves = loadGradeRereadList();
    expect(saves['history/brampton/1/20261220.json']?.evening).toBe(37);
    expect(Object.keys(saves).filter(k => k.startsWith('history/brampton/1/'))).toEqual(['history/brampton/1/20261220.json']);
  });
});

describe('rereadBody stamps the mark (CIV-5068)', () => {
  it('a re-read save carries the mark, and a save already at the grade is written once to add it', () => {
    const changed = rereadBody(JSON.stringify({ headway: 12, headwayByPeriod: { evening: 20 } }), '1', [row(0, 37), row(1, 37)]);
    expect('newBody' in changed && JSON.parse(changed.newBody)[GRADE_REREAD_FIELD]).toBe(REREAD_TICKET);
    const same = JSON.stringify({ headway: 12, headwayByPeriod: { evening: 37 } });
    const marked = rereadBody(same, '1', [row(0, 37), row(1, 37)]);
    expect('newBody' in marked && marked.changes).toEqual([]);
    expect('newBody' in marked && marked.newBody !== same).toBe(true);
    const again = 'newBody' in marked ? marked.newBody : '';
    const done = rereadBody(again, '1', [row(0, 37), row(1, 37)]);
    expect('newBody' in done && done.newBody).toBe(again);
  });
});

describe('build-history olderReading (CIV-5068)', () => {
  const cand = (periodKey: string, gradeReread?: true): Candidate => ({ periodKey, change: { periodKey, headway: 30, headwayByPeriod: { evening: 37 } as never, ...(gradeReread ? { gradeReread } : {}) } });
  it('a re-read v1 save is not read the older way; an older v1 save still is', () => {
    const out = buildRouteSnapshots('s', '1', [cand('20231029'), cand('20241027', true)], 2026, newBuildReport());
    const by = Object.fromEntries(out.map(s => [s.periodKey, s.olderReading ?? false]));
    expect(by['20241027']).toBe(false);
    expect(by['20231029']).toBe(true);
  });
});
