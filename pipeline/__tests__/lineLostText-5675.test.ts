// CIV-5675 (Atlas-Internal#1736): the gate said Intercity NL and Madison 81 and 82 were "not in the feed", "with no later
// service", though each runs again later in the feed (NL Dec 18; Madison from Jan 19 after a campus break). A line kept by
// CIV-5563's anchor-week rule that runs again later is named as such, with its date, and stays red.
import { describe, expect, it } from 'vitest';
import { evaluateAgency, lostLines, type ArtifactSummary } from '../releaseDiff.js';

const TODAY = '20261213';
const summary = (lines: string[], extra: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  counts: { stops: 1000, stopPoints: 1000, routes: lines.length, lines: lines.length },
  modes: ['Bus'], contentHash: lines.join(), routeSignatures: lines.map(l => `${l}|0,0|1,1`),
  lineRouteIds: Object.fromEntries(lines.map(l => [l, [`r${l}`]])),
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  ...extra,
});
const SERVICE = { start: '20261208', end: '20270331', calendarEnd: '20270331' };
const live = summary(['80', '81', '82']);

describe('line-lost text says what is true of each line (CIV-5675)', () => {
  it('a line that runs again later in the feed says so, with its date, never "not in the feed"', () => {
    const next = summary(['80'], { resumingRoutes: { r81: '20270119', r82: '20270119' }, anchorWeekRoutes: ['r81', 'r82'] });
    const lost = lostLines(live, next, SERVICE);
    expect(lost.map(l => l.text)).toEqual([
      '81 has no trips in the week read; runs again later in this feed, first on 20270119',
      '82 has no trips in the week read; runs again later in this feed, first on 20270119',
    ]);
    expect(lost.every(l => !l.pass)).toBe(true);
    const flags = evaluateAgency({ slug: 'madison-metro', live, next, service: SERVICE, allowMissingLive: false }, [], TODAY).filter(f => f.flag === 'line-lost');
    expect(flags.map(f => f.level)).toEqual(['red']);
    expect(flags[0].message).not.toMatch(/no later service|not in the feed/);
    expect(flags[0].message).toMatch(/^2 lines in the live release are missing from the new output \(/);
  });

  it('a line with no later service keeps the plain words', () => {
    const next = summary(['80', '82']);
    const flags = evaluateAgency({ slug: 'x', live, next, service: SERVICE, allowMissingLive: false }, [], TODAY).filter(f => f.flag === 'line-lost');
    expect(flags[0].message).toBe('1 line live has is gone, with no later service in this feed (81 not in the feed)');
  });
});
