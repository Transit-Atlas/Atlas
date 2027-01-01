// CIV-8093: on January 1, 2027 the release check refused a whole refresh. The build had begun to save card marks on every line
// (CIV-7730), so each agency whose timetable had ended no longer read as unchanged from live, and all 41 were red.
import { describe, expect, it } from 'vitest';
import { evaluateAgency } from '../releaseDiff.js';
import { summarizeArtifact } from '../releaseDiffSummary.js';
import { saveCardMarks } from '../saveCardMarks.js';
import { CARD_MARKS, CARD_MARKS_VERSION } from '../../shared/steadyCardRows.js';

const TODAY = '20270101', ENDED = '20261231', RUNNING = '20270430';
const line = (route: string, day: string, headway = 30) => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79, 43], [-79.1, 43.1]] },
  properties: { routeId: route, routeShortName: route, routeType: 3, directionId: 0, day, headway, tier: '30', departuresInDay: 30 } as Record<string, unknown>,
});
const agency = () => ['1', '2', '3', '4', '5', '6'].flatMap(route => [line(route, 'Weekday'), line(route, 'Saturday')]);
const summary = (features: ReturnType<typeof agency>) => summarizeArtifact(JSON.stringify({ type: 'FeatureCollection', features }), null, 'x');
/** The same lines as the release build writes them. */
const built = (features: ReturnType<typeof agency>) => { saveCardMarks(features); return features; };
/** What the release check says of them against the live file, which has no saved marks. */
const flags = (next: ReturnType<typeof agency>, end: string, live = agency()) =>
  evaluateAgency({ slug: 'x', live: summary(live), next: summary(next), service: { end }, allowMissingLive: false }, [], TODAY);
const reds = (...args: Parameters<typeof flags>) => flags(...args).filter(f => f.level === 'red').map(f => f.flag);

describe('an agency whose timetable has ended, at the release check', () => {
  it('passes when only the marks the build saves are new', () => {
    const next = built(agency());
    expect(next.every(f => f.properties.cardMarksVersion === CARD_MARKS_VERSION)).toBe(true);
    expect(flags(next, ENDED).map(f => [f.flag, f.level, f.message])).toEqual([['expired', 'yellow', `service ended ${ENDED}; output unchanged from live`]]);
  });

  it('passes when one file has a steady number and a faded mark the other lacks, or another version', () => {
    const marked = agency();
    for (const f of marked) {
      f.properties.cardMarksVersion = CARD_MARKS_VERSION + 1;
      for (const mark of CARD_MARKS) f.properties[mark] = { midday: 30 };
    }
    expect(reds(built(agency()), ENDED, marked)).toEqual([]);
    expect(reds(marked, ENDED)).toEqual([]);
  });

  it('is held when it loses a route, its weekday trips, or has a new wait', () => {
    expect(reds(built(agency().filter(f => f.properties.routeId !== '6')), ENDED)).toEqual(expect.arrayContaining(['expired', 'line-lost']));
    expect(reds(built(agency().filter(f => f.properties.day !== 'Weekday')), ENDED)).toEqual(expect.arrayContaining(['expired', 'day-lost']));
    const slower = agency();
    slower[0].properties.headway = 31;
    expect(reds(built(slower), ENDED)).toEqual(['expired']);
  });
});

it('an agency whose timetable still runs is judged as before', () => {
  expect(flags(built(agency()), RUNNING)).toEqual([]);
  expect(reds(built(agency().filter(f => f.properties.day !== 'Weekday')), RUNNING)).toContain('day-lost');
  expect(reds(built(agency().filter(f => f.properties.routeId !== '6')), RUNNING)).toContain('line-lost');
});
