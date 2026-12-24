import { describe, expect, it } from 'vitest';
import { applyAnalysisCriteria as applyAnalysisCriteriaToDays } from '../transit-phase2';
import { determineTier } from '../../shared/tierDeterminer';
import { peakBlockHoldsTier } from '../scheduleShapeRules';
import { DEFAULT_CRITERIA } from '../defaults';
import { WEEKDAYS, type RawRouteDepartures } from '../../types/gtfs';

// Most cases here describe one weekday timetable as a Monday row. The Weekday rollup needs
// service on its representative weekday (#710), so a Monday-only input stands for the same
// timetable running Mon-Fri. Inputs that list their own days are passed through unchanged.
const applyAnalysisCriteria: typeof applyAnalysisCriteriaToDays = (rows, ...rest) =>
  applyAnalysisCriteriaToDays(
    rows.every(row => row.day === 'Monday') ? rows.flatMap(row => WEEKDAYS.map(day => ({ ...row, day }))) : rows,
    ...rest,
  );

function raw(overrides: Partial<RawRouteDepartures> & { departureTimes: number[] }): RawRouteDepartures {
  const departureTimes = [...overrides.departureTimes].sort((a, b) => a - b);
  return {
    route: '1',
    dir: '0',
    day: 'Monday',
    routeType: '3',
    modeName: 'Bus',
    gaps: [],
    serviceSpan: { start: departureTimes[0], end: departureTimes[departureTimes.length - 1] },
    tripCount: departureTimes.length,
    serviceIds: ['1'],
    warnings: [],
    ...overrides,
    departureTimes,
  };
}

describe('applyAnalysisCriteria', () => {
  const sustainedTenMinuteTimes = (openingGap: number): number[] => [
    420,
    420 + openingGap,
    ...Array.from({ length: 17 }, (_, index) => 420 + openingGap + 10 + index * 10),
  ];

  it('allows one true opening edge up to tier plus ten minutes', () => {
    const results = applyAnalysisCriteria([
      raw({ route: 'edge-opening', departureTimes: sustainedTenMinuteTimes(20) }),
    ]);
    expect(results.find(item => item.route === 'edge-opening')).toMatchObject({ tier: '10', edgeGapAllowance: 'opening' });
  });

  it('does not use an opening edge above the tier-plus-ten ceiling for that tier', () => {
    const results = applyAnalysisCriteria([
      raw({ route: 'edge-too-long', departureTimes: sustainedTenMinuteTimes(21) }),
    ]);
    expect(results.find(item => item.route === 'edge-too-long')).toMatchObject({ edgeGapAllowance: 'opening' });
    expect(results.find(item => item.route === 'edge-too-long')?.tier).not.toBe('10');
  });

  it('does not treat an analysis-window boundary as a true service edge', () => {
    const results = applyAnalysisCriteria([
      raw({ route: 'window-boundary', departureTimes: [400, ...sustainedTenMinuteTimes(20)] }),
    ]);
    expect(results.find(item => item.route === 'window-boundary')).toMatchObject({ edgeGapAllowance: undefined });
  });

  it('allows both genuine service edges when the internal schedule remains sustained', () => {
    const times = sustainedTenMinuteTimes(20);
    times.push(times.at(-1)! + 20);
    const results = applyAnalysisCriteria([
      raw({ route: 'both-edges', departureTimes: times }),
    ]);
    expect(results.find(item => item.route === 'both-edges')).toMatchObject({ tier: '10', edgeGapAllowance: 'both' });
  });

  it('does not use an edge allowance when it would leave only three departures', () => {
    const results = applyAnalysisCriteria([
      raw({ route: 'sparse-edge', departureTimes: [420, 440, 450, 460] }),
    ]);
    // Four AM-peak trips over 40 minutes are less than an hour of service, so the pattern stays
    // one-off rather than rush-hour-only every 20 (#720 rating bar).
    expect(results.find(item => item.route === 'sparse-edge')).toMatchObject({
      tier: 'span',
      serviceClass: 'irregular',
      edgeGapAllowance: undefined,
    });
  });

  it('produces a normal daytime result unaffected by the overnight fallback', () => {
    // 08:00–18:00, every 15 -- real sustained daytime coverage (unlike the narrow rush-hour-only
    // burst cases the existing coverage check is meant to catch).
    const results = applyAnalysisCriteria([
      raw({ route: '504', departureTimes: Array.from({ length: 41 }, (_, i) => 480 + i * 15) }),
    ]);
    const r = results.find(x => x.route === '504');
    expect(r).toBeDefined();
    expect(r!.tier).toBe('15');
    expect(r!.warnings ?? []).not.toContain('Overnight-only service (outside daytime analysis window)');
    expect(r!.serviceClass).toBe('regular');
  });

  it('keeps predictable evening service visible as time-limited instead of irregular', () => {
    // NRT-style service: every 60 minutes for five repeated trips, but only during the evening.
    const results = applyAnalysisCriteria([
      raw({ route: '401', dir: '0', departureTimes: [1020, 1080, 1140, 1200, 1260] }),
      raw({ route: '401', dir: '1', departureTimes: [1020, 1080, 1140, 1200, 1260] }),
    ]);
    const routes = results.filter(x => x.route === '401');
    expect(routes).toHaveLength(2);
    expect(routes.every(x => x.tier === '60')).toBe(true);
    expect(routes.every(x => x.serviceClass === 'time-limited')).toBe(true);
  });

  it('classifies steady separate AM and PM peak blocks as rush-hour-only limited, not irregular (#720)', () => {
    const results = applyAnalysisCriteria([
      raw({
        route: '986',
        departureTimes: [
          ...Array.from({ length: 20 }, (_, i) => 362 + i * 6),
          ...Array.from({ length: 20 }, (_, i) => 906 + i * 6),
        ],
      }),
    ]);
    const r = results.find(x => x.route === '986');
    // Every 6 grades 8 on the one scale (CIV-1813), which riders see as 10.
    expect(r).toMatchObject({ tier: '8', serviceClass: 'time-limited', rushHourOnly: true });
    // A peak block without a steady cadence keeps the pattern one-off.
    const ragged = applyAnalysisCriteria([raw({ route: 'r', departureTimes: [362, 368, 470, 906, 912, 1010] })]);
    expect(ragged.find(x => x.route === 'r')).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
    // Three trips every 15, or four trips in 30 minutes, are less than the bar for a tier.
    const short = applyAnalysisCriteria([
      raw({ route: 'three', departureTimes: [420, 435, 450, 1020, 1035, 1050, 1065, 1080] }),
      raw({ route: 'four', departureTimes: [420, 430, 440, 450, 1020, 1030, 1040, 1050] }),
      raw({ route: 'hour', departureTimes: [420, 435, 450, 465, 480, 1020, 1035, 1050, 1065, 1080] }),
    ]);
    expect(short.find(x => x.route === 'three')).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
    expect(short.find(x => x.route === 'four')).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
    // Five trips every 15 over an hour in each peak hold every 15.
    expect(short.find(x => x.route === 'hour')).toMatchObject({ serviceClass: 'time-limited', tier: '15', rushHourOnly: true });
    // School buses at the bell are a burst, not a schedule every 1 (Edmonton 678 Weekday).
    const school = applyAnalysisCriteria([raw({ route: '678', departureTimes: [433, 434, 436, 941, 942, 943, 953] })]);
    expect(school.find(x => x.route === '678')).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
  });

  it('#1254: a steady rush-hour block reads its own cadence, including trips before 07:00', () => {
    const results = applyAnalysisCriteria([
      // OC Transpo 187 to Baseline: 06:38, 07:08, 07:36, 08:08 (every 30, one 32-minute gap).
      raw({ route: '187', departureTimes: [398, 428, 456, 488] }),
      // OC Transpo 275 to Tunney's Pasture: 05:39 then 06:04 to 08:16, only two trips after 07:00.
      raw({ route: '275', departureTimes: [339, 364, 394, 419, 451, 496] }),
      // OC Transpo 221 to Blair: 06:27, 06:36, 07:06, 07:57 (gaps 9, 30, 51) stays one-off.
      raw({ route: '221', departureTimes: [387, 396, 426, 477] }),
    ]);
    expect(results.find(x => x.route === '187')).toMatchObject({ serviceClass: 'time-limited', tier: '60', rushHourOnly: true });
    expect(results.find(x => x.route === '275')).toMatchObject({ serviceClass: 'time-limited', tier: '60', rushHourOnly: true });
    expect(results.find(x => x.route === '221')).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
  });

  it('#313: keeps an entirely overnight route instead of dropping it (TTC Blue Night pattern)', () => {
    // All departures ~1:12–2:12am next-day-encoded (25:12–26:12) -- zero in the 07:00–22:00 window.
    const results = applyAnalysisCriteria([
      raw({ route: '300', departureTimes: [1512, 1527, 1542, 1557, 1572, 1587, 1602, 1617] }), // every 15
    ]);
    const r = results.find(x => x.route === '300');
    expect(r).toBeDefined();
    expect(r!.tier).toBe('15');
    expect(r!.warnings).toContain('Overnight-only service (outside daytime analysis window)');
  });

  it('does not misclassify a tight overnight-only route as span via the daytime coverage check', () => {
    // Real ~10-min service across a 2.5-hour overnight span -- coverage against the (irrelevant)
    // 900-minute daytime window would be ~17%, which would wrongly force 'span' without the
    // fallback's coverage exemption. Span is >90min so the burst check doesn't independently catch it.
    const results = applyAnalysisCriteria([
      raw({ route: '999', departureTimes: Array.from({ length: 16 }, (_, i) => 1500 + i * 10) }),
    ]);
    const r = results.find(x => x.route === '999');
    expect(r!.tier).toBe('10');
  });

  it('a one-off route on one or two weekdays stays one-off, not part-time (#720, coast-rta TL-157)', () => {
    const results = applyAnalysisCriteria([
      raw({ route: 'TL-157', day: 'Tuesday', departureTimes: [400] }),
      raw({ route: 'TL-157', day: 'Thursday', departureTimes: [400] }),
    ]);
    expect(results.find(x => x.route === 'TL-157' && x.day === 'Weekday')).toMatchObject({ tier: 'span', serviceClass: 'irregular' });
  });

  it('draws a pattern with one departure a day as one-off, not dropped (#720, TARC 99)', () => {
    // TARC 99 (UPS West Louisville Shuttle): each of its shapes runs once a day, 04:29 or 22:10.
    const results = applyAnalysisCriteria([
      raw({ route: '888', departureTimes: [1500] }),
      raw({ route: '99', departureTimes: [269] }),
      raw({ route: '99', departureTimes: [1330], shapeId: 'evening' }),
      raw({ route: '99', departureTimes: [600], shapeId: 'midday' }),
    ]);
    for (const r of results.filter(x => x.route === '888' || x.route === '99')) {
      expect(r).toMatchObject({ tier: 'span', serviceClass: 'irregular', tripCount: 1 });
    }
    expect(results.filter(x => x.route === '99')).toHaveLength(3);
    expect(results.find(x => x.route === '888')).toBeDefined();
  });

  it('does not falsely promote two stray overnight trips into a real tier (span burst check still applies)', () => {
    // Two trips 30 minutes apart, isolated overnight -- a real span/burst, not sustained service.
    const results = applyAnalysisCriteria([
      raw({ route: '777', departureTimes: [1500, 1530] }),
    ]);
    const r = results.find(x => x.route === '777');
    expect(r!.tier).toBe('span');
    expect(r!.serviceClass).toBe('irregular');
  });

  it('accepts three repeated departures as the minimum sustained schedule evidence', () => {
    const results = applyAnalysisCriteria([
      raw({ route: '776', departureTimes: [1020, 1080, 1140] }),
    ]);
    const r = results.find(x => x.route === '776');
    expect(r).toMatchObject({ tier: '60', serviceClass: 'time-limited' });
  });

  it('uses the production tier map instead of the legacy fallback percentage', () => {
    const results = applyAnalysisCriteria([
      // A 28-minute gap mid-sample is past 20's grace (no near miss or edge allowance absorbs it), inside 30's.
      raw({ route: 'tier-map', departureTimes: [420, 440, 460, 480, 508, ...Array.from({ length: 6 }, (_, i) => 528 + i * 20)] }),
    ]);
    expect(results.find(item => item.route === 'tier-map')?.tier).toBe('30');
  });

  it('uses one real weekday for rollup statistics instead of merging weekdays into a fake timetable', () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
    const results = applyAnalysisCriteria(days.map((day, index) => raw({
      route: 'weekday-rollup',
      day,
      departureTimes: Array.from({ length: 17 }, (_, trip) => 480 + index * 5 + trip * 30),
    })));
    const weekday = results.find(item => item.route === 'weekday-rollup' && item.day === 'Weekday');

    expect(weekday).toMatchObject({ tier: '30', medianHeadway: 30, tripCount: 17 });
    expect(weekday?.times).toHaveLength(17);
    expect(weekday?.times[0]).toBe(480);
  });

  it('flags weekday tier variation while retaining the slowest weekday tier', () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
    const results = applyAnalysisCriteria(days.map((day) => raw({
      route: 'weekday-tier-variation',
      day,
      departureTimes: Array.from({ length: 17 }, (_, trip) => 480 + trip * (day === 'Friday' ? 15 : 30)),
    })));
    const weekday = results.find(item => item.route === 'weekday-tier-variation' && item.day === 'Weekday');

    expect(weekday).toMatchObject({ tier: '30', weekdayTierVariation: true });
  });

  describe('weekday variation is read on the public scale (CIV-1846, #1584)', () => {
    const weekdayWith = (route: string, headwayFor: (day: string) => number) => {
      const results = applyAnalysisCriteria(WEEKDAYS.map(day => raw({
        route,
        day,
        departureTimes: Array.from({ length: Math.floor(900 / headwayFor(day)) + 1 }, (_, trip) => 420 + trip * headwayFor(day)),
      })));
      return results.find(item => item.route === route && item.day === 'Weekday');
    };

    it('does not flag weekdays that differ only as every 8 vs every 10 (Lawrence KU 43)', () => {
      const weekday = weekdayWith('lawrence-43', day => (day === 'Friday' ? 10 : 8));
      expect(weekday?.tier).toBe('10');
      expect(weekday?.weekdayTierVariation).toBeUndefined();
    });

    it('still flags weekdays whose public grades differ (every 10 vs every 15)', () => {
      const weekday = weekdayWith('ten-vs-fifteen', day => (day === 'Friday' ? 15 : 10));
      expect(weekday).toMatchObject({ tier: '15', weekdayTierVariation: true });
    });

    it('still flags every 8 vs every 15, since 8 shows as every 10', () => {
      const weekday = weekdayWith('eight-vs-fifteen', day => (day === 'Friday' ? 15 : 8));
      expect(weekday).toMatchObject({ tier: '15', weekdayTierVariation: true });
    });
  });

  describe('one weekday that reads one-off does not decide the Weekday (CIV-1084)', () => {
    // Pierce County Ferries 18987 to Steilacoom: alternate Mondays drop the 11:10 sailing, leaving
    // two departures 09:00-15:00, so that Monday alone reads split-peak (one-off).
    const hm = (s: string) => s.split(' ').map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
    const fullDay = hm('05:15 06:20 07:35 08:55 10:05 11:10 12:45 15:15 16:25 17:35 18:45 19:55 21:10 22:50');
    const thinDay = fullDay.filter(t => t !== 11 * 60 + 10);
    const weekday = (thinDays: string[]) => applyAnalysisCriteria(WEEKDAYS.map(day => raw({
      route: '18987', routeType: '4', modeName: 'Ferry', day, departureTimes: thinDays.includes(day) ? thinDay : fullDay,
    }))).find(item => item.day === 'Weekday');

    it('rates the Weekday from the other four days, no better than infrequent, and notes the variation', () => {
      expect(weekday([])).toMatchObject({ serviceClass: 'regular', tier: 'infrequent' });
      expect(weekday(['Monday'])).toMatchObject({ serviceClass: 'regular', tier: 'infrequent', weekdayTierVariation: true });
    });

    it('stays one-off when two weekdays, or all five, read one-off', () => {
      expect(weekday(['Monday', 'Tuesday'])).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
      expect(weekday([...WEEKDAYS])).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
    });

    it('stays one-off when the other weekdays have no period headway either (GO 90 to Oshawa)', () => {
      // 05:30, 00:55 and 02:20 Monday to Thursday; Friday drops the 00:55.
      const go90 = applyAnalysisCriteria(WEEKDAYS.map(day => raw({
        route: '90', day, departureTimes: day === 'Friday' ? hm('05:30 26:20') : hm('05:30 24:55 26:20'),
      }))).find(item => item.day === 'Weekday');
      expect(go90).toMatchObject({ serviceClass: 'irregular', tier: 'span' });
    });
  });

  it('keeps full-day departure times in a rail weekday rollup', () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
    const results = applyAnalysisCriteria(days.map(day => raw({
      route: 'rail-full-day',
      day,
      routeType: '2',
      departureTimes: [480, 600, 840, 1080, 1320],
    })));
    const weekday = results.find(item => item.route === 'rail-full-day' && item.day === 'Weekday');

    expect(weekday?.times).toEqual([480, 600, 840, 1080, 1320]);
  });

  it('rates a rail direction from the whole day when its midday sample is two trains (CIV-1085, NJT Rail 1)', () => {
    // NJT Atlantic City Line to Philadelphia, weekdays: 12 trains every 70-120 min; only 10:12 and
    // 12:04 fall in 09:30-14:30, so the midday sample read irregular.
    const hhmm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    const results = applyAnalysisCriteria([raw({
      route: 'njt-rail-1',
      routeType: '2',
      departureTimes: ['04:11', '05:38', '06:49', '08:20', '10:12', '12:04', '14:38', '15:47', '16:59', '18:54', '20:53', '22:51'].map(hhmm),
    })]);
    const weekday = results.find(item => item.route === 'njt-rail-1' && item.day === 'Weekday');

    expect(weekday).toMatchObject({ serviceClass: 'regular', tier: 'infrequent' });
  });

  it('keeps a rush-hour rail line with two midday trains off the all-day scale (CIV-1085)', () => {
    const peak = (from: number) => Array.from({ length: 9 }, (_, i) => from + i * 15);
    const results = applyAnalysisCriteria([raw({
      route: 'rush-rail',
      routeType: '2',
      departureTimes: [...peak(390), 660, 780, ...peak(960)],
    })]);
    const weekday = results.find(item => item.route === 'rush-rail' && item.day === 'Weekday');

    // Rush-hour-only service as before (#720), not an all-day line rated from the peaks.
    expect(weekday?.serviceClass).not.toBe('regular');
  });

  it('correctly falls to infrequent/span rather than a false tight tier when a day bucket mixes two separate overnight blocks (real TTC 300 pattern)', () => {
    // Tail of one night's run (233-263, non-extended) plus the start of the next night's run
    // (1512+, extended) landing in the same calendar-day bucket -- a real GTFS quirk confirmed
    // against TTC's actual feed. The ~20hr gap between them must not average into a plausible-
    // looking tier.
    const results = applyAnalysisCriteria([
      raw({ route: '300', dir: '1', departureTimes: [233, 248, 263, 1512, 1527, 1542, 1557, 1572, 1587, 1602, 1620, 1635, 1650] }),
    ]);
    const r = results.find(x => x.route === '300' && x.dir === '1');
    expect(r).toBeDefined();
    expect(['span', 'infrequent']).toContain(r!.tier);
  });
});

describe('tier-specific internal near-miss allowances', () => {
  it('allows one 10-minute near miss when ten percent permits it', () => {
    const gaps = [15, ...Array(9).fill(10)];
    expect(determineTier(gaps, gaps.length + 1, gaps.reduce((a, b) => a + b, 0), [10], 5, 0, 0.15, 0.05, {
      10: 0.10,
    })).toBe('10');
  });

  it('counts a qualifying edge allowance against the same near-miss budget', () => {
    const gaps = [15, ...Array(9).fill(10)];
    const span = gaps.reduce((a, b) => a + b, 0);
    expect(determineTier(gaps, gaps.length + 1, span, [10], 5, 0, 0.15, 0.05, {
      10: 0.10,
    }, 1)).toBe('span');
  });

  it('allows one near miss on a whole-day sample where five percent rounds below one, none on a short one', () => {
    // GRACE_FLOOR_MIN_GAPS: an hourly line over a 12-hour window (12 gaps) allowed no gap inside
    // the grace, so one 61-minute gap failed it (wmata P72 Saturday). Ten gaps carry one near
    // miss; seven do not.
    const gaps = [25, ...Array(9).fill(20)];
    expect(determineTier(gaps, gaps.length + 1, gaps.reduce((a, b) => a + b, 0), [20], 5, 0, 0.15, 0.05, {
      20: 0.05,
    })).toBe('20');
    const short = [25, ...Array(6).fill(20)];
    expect(determineTier(short, short.length + 1, short.reduce((a, b) => a + b, 0), [20], 5, 0, 0.15, 0.05, {
      20: 0.05,
    })).toBe('span');
    const hourly = [61, ...Array(11).fill(60)];
    expect(determineTier(hourly, hourly.length + 1, hourly.reduce((a, b) => a + b, 0), [60], 5, 0, 0.15, 0.05, {
      60: 0.05,
    })).toBe('60');
    expect(determineTier([61, 62, ...Array(10).fill(60)], 13, 722, [60], 5, 0, 0.15, 0.05, { 60: 0.05 })).toBe('span');
  });

  it('caps a large period at three internal near misses', () => {
    const gaps = [65, 65, 65, 65, ...Array(56).fill(60)];
    expect(determineTier(gaps, gaps.length + 1, gaps.reduce((a, b) => a + b, 0), [60], 5, 0, 0.15, 0.05, {
      60: 0.05,
    })).toBe('span');
  });
});

describe('partial-weekday routes (#710)', () => {
  it('gives a route that runs on only 2 of 5 weekdays the tier infrequent with no timetable', () => {
    const results = applyAnalysisCriteriaToDays((['Thursday', 'Friday'] as const).map(day => raw({
      route: 'thu-fri', day, departureTimes: Array.from({ length: 14 }, (_, i) => 1065 + i * 27),
    })));
    const weekday = results.find(item => item.route === 'thu-fri' && item.day === 'Weekday');
    expect(weekday).toMatchObject({ tier: 'infrequent', partialWeekday: true, times: [] });
    // #710: the days themselves publish with it, so the card can name them.
    expect(weekday?.weekdayDays).toEqual(['Thursday', 'Friday']);
  });

  it('keeps a frequency tier for a route on 3 of 5 weekdays (Wed-Fri) and 4 of 5 (no Monday)', () => {
    for (const days of [['Wednesday', 'Thursday', 'Friday'], ['Tuesday', 'Wednesday', 'Thursday', 'Friday']] as const) {
      const results = applyAnalysisCriteriaToDays(days.map(day => raw({
        route: 'part-week', day, departureTimes: Array.from({ length: 30 }, (_, i) => 420 + i * 15),
      })));
      const weekday = results.find(item => item.route === 'part-week' && item.day === 'Weekday');
      expect(weekday?.tier, days.join()).toBe('15');
      expect(weekday?.partialWeekday, days.join()).toBeUndefined();
      // #710: a 3-4 day route keeps its tier and still says which days it runs.
      expect(weekday?.weekdayDays, days.join()).toEqual([...days]);
    }
  });
});

describe('partial-weekday decision is per route direction (#710)', () => {
  it('does not mark a route partial when each weekday runs on its own shape', () => {
    const results = applyAnalysisCriteriaToDays(WEEKDAYS.map((day, index) => raw({
      route: 'shape-per-day', day, shapeId: `shape-${index}`, departureTimes: Array.from({ length: 30 }, (_, i) => 420 + i * 30),
    })));
    const weekday = results.filter(item => item.route === 'shape-per-day' && item.day === 'Weekday');
    expect(weekday.length).toBe(5);
    for (const item of weekday) {
      expect(item.partialWeekday).toBeUndefined();
      expect(item.tier).toBe('30');
      // #710: five weekdays between the shapes publish no days.
      expect(item.weekdayDays).toBeUndefined();
    }
  });

  it('uses the route-direction weekday count when it is supplied', () => {
    const rows = (['Tuesday', 'Wednesday'] as const).map(day => raw({ route: 'cd-added', day, departureTimes: Array.from({ length: 30 }, (_, i) => 420 + i * 12) }));
    const partial = applyAnalysisCriteriaToDays(rows).find(item => item.day === 'Weekday');
    const full = applyAnalysisCriteriaToDays(rows, undefined, undefined, new Map([['cd-added::0', 5]])).find(item => item.day === 'Weekday');
    expect(partial?.partialWeekday).toBe(true);
    expect(partial?.weekdayDays).toEqual(['Tuesday', 'Wednesday']);
    expect(full?.partialWeekday).toBeUndefined();
    // #710: the supplied count overrules the raw days, so no days publish beside the full-week tier.
    expect(full?.weekdayDays).toBeUndefined();
    expect(full?.tier).toBe('15');
  });
});

describe('peakBlockHoldsTier: the bar for a rush-hour block to hold a tier (#720)', () => {
  it('needs an hour and two cycles of the tier', () => {
    expect(peakBlockHoldsTier('15', [15, 15, 15, 15], 60)).toBe(true);
    expect(peakBlockHoldsTier('15', [15, 15, 15], 45)).toBe(false);
    expect(peakBlockHoldsTier('10', [10, 10, 10], 30)).toBe(false);
    // Every 60 needs two hours, not one.
    expect(peakBlockHoldsTier('60', [55, 60, 65], 119)).toBe(false);
    expect(peakBlockHoldsTier('60', [60, 60, 60], 180)).toBe(true);
    // #1254: a block whose gaps all sit well inside the tier needs two of its own longest gaps, not two hours.
    expect(peakBlockHoldsTier('60', [30, 28, 32], 90)).toBe(true);
    expect(peakBlockHoldsTier('60', [30, 28], 58)).toBe(false);
    // Infrequent has no cycle of its own: two of the block's median gaps.
    expect(peakBlockHoldsTier('infrequent', [80, 90, 100], 179)).toBe(false);
    expect(peakBlockHoldsTier('infrequent', [80, 90, 100], 270)).toBe(true);
    expect(peakBlockHoldsTier('span', [10, 10, 10], 120)).toBe(false);
  });
});

