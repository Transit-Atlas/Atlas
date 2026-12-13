import { describe, expect, it } from 'vitest';
import { cleanHeadsign } from '../cleanHeadsign';
import { escapeRegExp } from '../escapeRegExp';
import { FREQUENT_WINDOW_HOURS } from '../frequentService';
import { MAX_BRACKET_SEC } from '../liveCore';
import { round3 } from '../liveFormat';
import { liveRecorderFeed } from '../liveRecorderFeeds';
import { dirIdNum } from '../routeBranchGeometry';
import { dirIdNum as dirIdNumFromTrunk } from '../routeCardTrunk';
import { getRouteLabel, routeDisplay, shouldHideNumericRouteShortName } from '../routeDisplay';
import { SEGMENT_DEFAULTS } from '../segmentProjection';
import { median } from '../segmentStats';
import { escapeAttr } from '../seo';

// CIV-5341: every expected value below was computed from the code as it stood before the copies were folded.

describe('CIV-5341: shared/ copies folded into one place', () => {
  it('median is the one median (liveCore used its own copy)', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([1.5, 2.5])).toBe(2);
    expect(median([10, 2, 7, 7, 1, 100])).toBe(7);
  });

  it('escapeAttr is exported once from seo', () => {
    expect(escapeAttr('a&b "c" <d> &amp;')).toBe('a&amp;b &quot;c&quot; &lt;d&gt; &amp;amp;');
    expect(escapeAttr('')).toBe('');
    expect(escapeAttr('plain')).toBe('plain');
  });

  it('dirIdNum is exported once from routeBranchGeometry, and routeCardTrunk still re-exports it', () => {
    expect(dirIdNumFromTrunk).toBe(dirIdNum);
    const values: (number | string | undefined | null)[] = [0, 1, '1', ' 2 ', 'x', '', undefined, null, NaN, 2.5, '-1', Infinity];
    expect(values.map(v => dirIdNum(v))).toEqual([0, 1, 1, 2, 0, 0, 0, 0, 0, 2.5, -1, 0]);
  });

  it('escapeRegExp escapes every pattern character and leaves the hyphen and slash alone', () => {
    expect(escapeRegExp('a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o-p/q')).toBe('a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o-p/q');
    expect(liveRecorderFeed('yrt')?.routeFilterSource).toBe('^(601|60102|603|60301|605|607)$');
  });

  it('cleanHeadsign escapes the route names it builds patterns from', () => {
    const cases: [string, string | null, string | null, string][] = [
      ['A.1 Downtown', 'A.1', null, 'Downtown'],
      ['AX1 Downtown', 'A.1', null, 'AX1 Downtown'],
      ['1 Main+ St towards Downtown', '1', 'Main+ St', 'Downtown'],
      ['Main+ St to Downtown', '1', 'Main+ St', 'Downtown'],
      ['(5) Mall', '(5)', null, 'Mall'],
      ['MAX GREEN CITY CENTRE', null, 'MAX GREEN Line', 'CITY CENTRE'],
      ['Route 5.1', '5.1', null, ''],
      ['Route 5x1', '5.1', null, 'Route 5x1'],
      ['ROUTE [7]', '[7]', null, ''],
      ['$5 Loop', '$5', null, 'Loop'],
    ];
    expect(cases.map(([h, s, l]) => cleanHeadsign(h, s, l))).toEqual(cases.map(c => c[3]));
  });

  it('MAX_BRACKET_SEC reads the segment default instead of retyping 150', () => {
    expect(MAX_BRACKET_SEC).toBe(150);
    expect(MAX_BRACKET_SEC).toBe(SEGMENT_DEFAULTS.maxBracketGapSec);
  });

  it('round3 rounds to three decimals as the three private copies did', () => {
    expect([0.12345, 2 / 3, 1.0005, 0.0005, 0, 5, 1e-7, 123.4565, 0.9995].map(round3)).toEqual([0.123, 0.667, 1.001, 0.001, 0, 5, 0, 123.457, 1]);
    expect(Object.is(round3(-0.0004), -0)).toBe(true);
  });

  it('FREQUENT_WINDOW_HOURS keeps its values, built from the periods constants', () => {
    expect(FREQUENT_WINDOW_HOURS).toEqual({ daytime: { start: 7, end: 19 }, extended: { start: 7, end: 24 } });
  });

  it('routeDisplay gives the same label for every route type and mode (the mode never changed it)', () => {
    const labels: [string | null, string, { primary: string; secondary?: string; text: string }][] = [
      ['5.1', '5.1 Foo', { primary: '5.1', secondary: 'Foo', text: '5.1 — Foo' }],
      ['5.1', 'Route 5.1: Foo', { primary: '5.1', secondary: 'Foo', text: '5.1 — Foo' }],
      ['5x1', '5.1 Foo', { primary: '5x1', secondary: '5.1 Foo', text: '5x1 — 5.1 Foo' }],
      ['(5)', '(5) - Bar', { primary: '(5)', secondary: 'Bar', text: '(5) — Bar' }],
      ['10', '10 Bathurst', { primary: '10', secondary: 'Bathurst', text: '10 — Bathurst' }],
      ['10', 'Route 10', { primary: '10', text: '10' }],
      ['1', 'Line 1 (Yonge-University)', { primary: 'Line 1', secondary: 'Yonge-University', text: 'Line 1 — Yonge-University' }],
      ['30053', 'Expo Line', { primary: 'Expo Line', text: 'Expo Line' }],
      ['30053', 'SeaBus', { primary: 'SeaBus', text: 'SeaBus' }],
      ['300', 'Expo Line', { primary: '300', secondary: 'Expo Line', text: '300 — Expo Line' }],
      ['3005', 'Some Line', { primary: '3005', secondary: 'Some Line', text: '3005 — Some Line' }],
      ['12345', 'Foo Bar', { primary: '12345', secondary: 'Foo Bar', text: '12345 — Foo Bar' }],
      [null, 'Line 4', { primary: 'Line 4', text: 'Line 4' }],
      ['A+', 'A+ Express', { primary: 'A+', secondary: 'Express', text: 'A+ — Express' }],
    ];
    const routeTypes = [undefined, 0, 1, 2, 3, 4, '1', '', null, 700];
    for (const [shortName, longName, expected] of labels) {
      for (const routeType of routeTypes) {
        expect(routeDisplay({ shortName, longName, routeType, agencySlug: routeType === 700 ? 'ttc' : undefined })).toEqual(expected);
      }
    }
    for (const mode of [1, 2, 4]) {
      expect(routeDisplay({ shortName: '30053', longName: 'Expo Line', mode, routeType: 1, agencyName: 'TTC' })).toEqual({ primary: 'Expo Line', text: 'Expo Line' });
    }
    expect(getRouteLabel('5.1', '5.1 Foo')).toBe('5.1');
    expect(getRouteLabel('10', '10 Bathurst')).toBe('10');
  });

  it('shouldHideNumericRouteShortName ignores its mode argument', () => {
    const calls: [string, string, number | undefined][] = [['30053', 'Expo Line', 1], ['30053', 'Expo Line', undefined], ['300', 'Expo Line', 2], ['12345', 'Foo', 4], ['12345', 'Seabus', 4], ['1234', 'SeaBus', 2]];
    expect(calls.map(([s, l, m]) => shouldHideNumericRouteShortName(s, l, m))).toEqual([true, true, false, false, true, false]);
  });
});
