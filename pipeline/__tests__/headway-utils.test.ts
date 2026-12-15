import { describe, expect, it } from 'vitest';
import { withNextMorning, runsBeforeNightMidpoint, computeDepartureSpan, countDayDepartures, adaptiveMedianHeadwayInWindow, departuresInWindow, computeHourDepartureCounts, hasDepartureInClockHour, computeHourMaxGaps, computePeriodCoverageHeadways, computePeriodHeadways, computePeriodMaxGaps, computePeriodSustained, computeResearchFrequentService, forCrossMidnightWindow, HEADLINE_MIN_DEPARTURES, HEADLINE_WINDOWS, headlineWindowValue, hasGenuineBranchPattern, hasSustainedFrequentService, headsignOverlapMinHeadway, isSustainedHeadway, medianHeadwayInWindow, nightServiceDepartureTimes, resolveTerminalHeadway, resolveTerminalPeriodHeadway, sustainedMedianHeadwayInWindow, TIER_RANK } from '../headway-utils';
import { SPARKLINE_HOURS, TIME_PERIODS } from '../../shared/config';

describe('computePeriodCoverageHeadways', () => {
  it('measures a late start followed by steady service from its first trip (CIV-5566)', () => {
    const times = [480, 490, 500, 510, 520, 530, 540];
    expect(computePeriodCoverageHeadways(times).amPeak).toBe(10);
    expect(computePeriodHeadways(times).amPeak).toBe(10);
    expect(computePeriodMaxGaps(times).amPeak).toBe(10);
  });

  it.each(TIME_PERIODS)('keeps true full-window service in $key', ({ key, startHour, endHour }) => {
    const times = Array.from({ length: (endHour - startHour) * 6 + 1 }, (_, i) => startHour * 60 + i * 10);
    expect(computePeriodCoverageHeadways(times)[key]).toBe(10);
  });

  it('keeps the wait from the period start when service runs on across it or the run after is not steady (CIV-5566)', () => {
    // Niagara 115-like: no trip before 7:22, then every 20: measured from 7:22.
    expect(computePeriodCoverageHeadways([442, 462, 482, 502, 522, 539]).amPeak).toBe(20);
    // Every 8 from 5:58 on across 6:00 (CIV-3121, TransLink R2-like): no late start, the 6:00 to 6:11 wait stays.
    expect(computePeriodCoverageHeadways([358, ...Array.from({ length: 21 }, (_, i) => 371 + i * 8)]).amPeak).toBe(11);
    // A late start whose run after has a long hole: the lead stays counted.
    expect(computePeriodCoverageHeadways([450, 455, 460, 520, 525, 530]).amPeak).toBe(90);
    // Late start and early end tie: the lead stays counted.
    expect(computePeriodCoverageHeadways([420, 430, 440, 450, 460, 470, 480]).amPeak).toBe(60);
  });

  it('counts the end gap even when there is no later departure', () => {
    expect(computePeriodCoverageHeadways([360, 370, 380, 390]).amPeak).toBe(150);
  });

  it('counts the longest internal gap', () => {
    expect(computePeriodCoverageHeadways([360, 370, 380, 500, 510, 520, 530, 540]).amPeak).toBe(120);
  });

  it('measures one or two departures without requiring a median', () => {
    expect(computePeriodCoverageHeadways([450]).amPeak).toBe(90);
    expect(computePeriodCoverageHeadways([390, 510]).amPeak).toBe(120);
    expect(computePeriodHeadways([390, 510]).amPeak).toBeNull();
  });

  it('returns explicit nulls for empty periods even with surrounding departures', () => {
    expect(computePeriodCoverageHeadways([359, 541]).amPeak).toBeNull();
    expect(Object.values(computePeriodCoverageHeadways([]))).toEqual(TIME_PERIODS.map(() => null));
  });

  it('counts a departure at a period boundary in the period it starts, not the one it ends', () => {
    expect(computePeriodCoverageHeadways([360]).amPeak).toBe(180);
    // 09:00 opens midday; it is not AM-peak service.
    expect(computePeriodCoverageHeadways([540])).toMatchObject({ amPeak: null, midday: 360 });
  });

  it('does not read a 06:00 first trip as overnight service (coast-rta TL-147)', () => {
    // coast-rta TL-147 (trip TL-1923): one window 06:00-07:00 every 2666 s, departures 06:00 and 06:44.
    // Overnight ends at 30:00, the next morning's 06:00, which is the AM peak's start.
    const coverage = computePeriodCoverageHeadways([360, 360 + 2666 / 60]);
    expect(coverage.overnight).toBeNull();
    expect(coverage.amPeak).toBe(136);
  });

  it('rounds fractional waits up and ignores duplicates without mutating the input', () => {
    const times = [540, 380.1, 360, 380.1, 520];
    expect(computePeriodCoverageHeadways(times).amPeak).toBe(140);
    expect(times).toEqual([540, 380.1, 360, 380.1, 520]);
    // CIV-5566: a late start at 6:20 then every 20 is measured from its first trip; the 6:00 to 6:20.1 wait (21) is left out.
    expect(computePeriodCoverageHeadways([380.1, 400, 420, 440, 460, 480, 500, 520, 540]).amPeak).toBe(20);
  });

  it('treats plain, extended, and mixed midnight notation identically', () => {
    const extended = Array.from({ length: 43 }, (_, i) => 1380 + i * 10);
    const plain = extended.map(t => t % 1440);
    expect(computePeriodCoverageHeadways(plain)).toMatchObject({ late: 10, overnight: 10 });
    expect(computePeriodCoverageHeadways(extended)).toMatchObject({ late: 10, overnight: 10 });
    expect(computePeriodCoverageHeadways([...plain, ...extended])).toMatchObject({ late: 10, overnight: 10 });
  });
});

describe('medianHeadwayInWindow', () => {
  it('does not expose a sparse two-departure cluster as an hourly headway', () => {
    expect(medianHeadwayInWindow([13 * 60 + 20, 13 * 60 + 30], 13 * 60, 14 * 60 + 30, 3)).toBeNull();
  });

  it('keeps a real three-departure service pattern', () => {
    expect(medianHeadwayInWindow([13 * 60, 13 * 60 + 30, 14 * 60], 13 * 60, 14 * 60 + 30, 3)).toBe(30);
  });

  // Issue #280: 3 departures -> 2 gaps is the floor everywhere minDeps=3 is used, so an
  // even-length gap array is the common case, not an edge case. The true median of two
  // values is their average, not the upper one.
  it('averages the two middle gaps for an even-length gap array instead of taking the upper one', () => {
    expect(medianHeadwayInWindow([13 * 60, 13 * 60 + 10, 13 * 60 + 30], 13 * 60, 14 * 60, 3)).toBe(15);
  });
});

describe('sustainedMedianHeadwayInWindow', () => {
  // Issue #279: Halifax route 330 direction 1, the AI-217 motivating case -- a rush-hour-only
  // commuter express. 9 trips packed into 6:20-8:05am plus one isolated 2:30pm trip. A plain
  // median (see medianHeadwayInWindow) is robust to that single outlier and still reports ~10min,
  // which is exactly the misleading "all-day" number AI-217 was written to prevent. Real GTFS
  // times (minutes since midnight): 6:20, 6:50, 6:55, 7:05, 7:15, 7:30, 7:35, 7:55, 8:05, 14:30.
  it('rejects a peak-cluster-plus-outlier pattern (Halifax 330) instead of reporting the cluster median', () => {
    const times = [380, 410, 415, 425, 435, 450, 455, 475, 485, 870];
    expect(sustainedMedianHeadwayInWindow(times, 360, 1320, 3)).toBeNull();
  });

  // Issue #279: TTC route 32 has real, consistent all-day service (5-15min gaps literally all
  // day) that happens to fall partly outside the midday/PM-peak windows at some stops -- it
  // should NOT be suppressed just because it doesn't fit those fixed hours.
  it('keeps a route with real, evenly-spread all-day service, even with some schedule variation', () => {
    const times: number[] = [];
    for (let t = 360; t <= 1320; t += 10) times.push(t); // consistent 10min service, 6am-10pm
    // a few slower 15min gaps sprinkled in (evening slowdown) -- still nowhere near dominant
    expect(sustainedMedianHeadwayInWindow(times, 360, 1320, 3)).toBe(10);
  });
});

describe('adaptiveMedianHeadwayInWindow', () => {
  // Issue #282: TTC route 10 direction 0, Van Horne, real weekday departures 14:15/14:45/15:15/
  // 15:45 -- a strict 60-min window for hour 14 only catches 14:15 and 14:45 (2 departures),
  // short of the 3-departure minimum. Must still widen to the 90-min window to report the real
  // 30-min service instead of going null.
  it('widens past 60 minutes when the strict hour does not have enough departures on its own', () => {
    const times = [14 * 60 + 15, 14 * 60 + 45, 15 * 60 + 15, 15 * 60 + 45];
    expect(adaptiveMedianHeadwayInWindow(times, 14 * 60, 3)).toBe(30);
  });

  // Issue #282: TTC route 5 direction 1, real weekday AM ramp-up -- 06:00/06:20/06:40 (~20min
  // service), then tightening from 06:48 to every ~4-9min by 07:30+. Both hour 6 and hour 7
  // already clear 3 departures within a strict 60 minutes on their own, so the adaptive window
  // must NOT reach into the neighboring hour and blend the two real, different frequencies.
  it('does not widen into the next hour when the strict hour already has enough departures', () => {
    const hour6 = [6 * 60, 6 * 60 + 20, 6 * 60 + 40];
    const hour7 = [7 * 60 + 6, 7 * 60 + 15, 7 * 60 + 24, 7 * 60 + 32, 7 * 60 + 40, 7 * 60 + 48, 7 * 60 + 56];
    const times = [...hour6, ...hour7];
    expect(adaptiveMedianHeadwayInWindow(times, 6 * 60, 3)).toBe(20);
    expect(adaptiveMedianHeadwayInWindow(times, 7 * 60, 3)).toBe(8);
  });

  it('still returns null when neither the strict nor the widened window has enough departures', () => {
    expect(adaptiveMedianHeadwayInWindow([13 * 60 + 20, 13 * 60 + 30], 13 * 60, 3)).toBeNull();
  });

  // CIV-1109 (#1214): Madison Metro 80 "Memorial Union via Eagle Heights", weekday. Nothing reaches
  // the terminal between 4 and 5 PM; the first afternoon arrivals are 5:02, 5:17 and 5:26. The
  // 90-minute window read them as "every 12" at 4 PM. An hour with no departure of its own has no value.
  it('never widens an hour that has no departure of its own', () => {
    const times = [17 * 60 + 2, 17 * 60 + 17, 17 * 60 + 26, 17 * 60 + 33, 17 * 60 + 40];
    expect(adaptiveMedianHeadwayInWindow(times, 16 * 60, 3)).toBeNull();
    expect(adaptiveMedianHeadwayInWindow(times, 17 * 60, 3)).toBe(8);
  });

  // The one departure at 4:45 still lets the hour widen (#282's rescue is unchanged).
  it('still widens an hour that has one or two departures of its own', () => {
    const times = [16 * 60 + 45, 17 * 60 + 2, 17 * 60 + 17];
    expect(adaptiveMedianHeadwayInWindow(times, 16 * 60, 3)).toBe(16);
  });

  // A departure at exactly the next hour's :00 belongs to the next hour, so it does not let this one widen.
  it('does not count a departure at the next hour\'s start as this hour\'s own', () => {
    const times = [17 * 60, 17 * 60 + 10, 17 * 60 + 20];
    expect(adaptiveMedianHeadwayInWindow(times, 16 * 60, 3)).toBeNull();
    expect(adaptiveMedianHeadwayInWindow(times, 17 * 60, 3)).toBe(10);
  });
});

describe('hasDepartureInClockHour', () => {
  it('reads [start, start + 60) only', () => {
    expect(hasDepartureInClockHour([16 * 60 + 59], 16 * 60)).toBe(true);
    expect(hasDepartureInClockHour([17 * 60], 16 * 60)).toBe(false);
    expect(hasDepartureInClockHour([], 16 * 60)).toBe(false);
  });

  // #297: plain-notation 2-4 AM trips count in the overnight hours through the +1440 fold.
  it('counts plain-notation overnight trips in the folded hour', () => {
    expect(hasDepartureInClockHour([2 * 60 + 10], 26 * 60)).toBe(true);
    expect(hasDepartureInClockHour([4 * 60 + 39], 27 * 60)).toBe(false);
    expect(hasDepartureInClockHour([4 * 60 + 39], 28 * 60)).toBe(true);
  });
});

describe('forCrossMidnightWindow', () => {
  it('leaves departures untouched for a window that does not cross midnight', () => {
    const times = [420, 480, 540];
    expect(forCrossMidnightWindow(times, 1320)).toEqual(times);
  });

  // Issue #297: CTA Red Line real overnight departures are plain-notation (e.g. 2:00am = 120),
  // not GTFS extended notation (>=24:00). A window that crosses midnight (end > 1440) must also
  // catch those via a +1440-shifted copy, or they never land in [start,end] on their own.
  it('adds a +1440-shifted copy of sub-1440 times when the window crosses midnight', () => {
    const times = [120, 260, 480]; // 2:00am, 4:20am, 8:00am
    expect(forCrossMidnightWindow(times, 1800)).toEqual([120, 260, 480, 1560, 1700, 1920]);
  });

  it('does not drop or duplicate a genuine extended-notation departure already in range', () => {
    const times = [1500, 1620]; // 1:00am, 3:00am extended notation
    expect(forCrossMidnightWindow(times, 1800)).toEqual([1500, 1620]);
  });
});

describe('adaptiveMedianHeadwayInWindow — cross-midnight (#297)', () => {
  // CTA Red Line pattern: real 2-4am service encoded in plain notation, zero extended-notation
  // departures. Hour 26 (2am) and 27 (3am) must resolve via the shifted equivalent (120-180,
  // 180-240) since nothing exists in raw [1560,1620]/[1620,1680].
  it('resolves an overnight hour from plain-notation departures with no extended-notation equivalent', () => {
    const times = [120, 132, 144, 156, 168, 180]; // 2:00-3:00am, every 12min, plain notation
    expect(adaptiveMedianHeadwayInWindow(times, 26 * 60, 3)).toBe(12);
  });

  it('still resolves an overnight hour normally when the feed uses extended notation', () => {
    const times = [1560, 1572, 1584, 1596]; // 2:00-2:36am, extended notation
    expect(adaptiveMedianHeadwayInWindow(times, 26 * 60, 3)).toBe(12);
  });

  it('does not fabricate overnight service when there truly is none in either notation', () => {
    const times = [420, 480, 540]; // normal daytime service only
    expect(adaptiveMedianHeadwayInWindow(times, 26 * 60, 3)).toBeNull();
  });

  // CIV-1106 / CIV-1109: TTC 504 westbound weekday. Three 2 AM streetcars, none at 3 AM, and the
  // next morning's first trips at 4:39, 4:49 and 4:59 (plain notation). 3 AM read the 4 AM trips
  // through the widened window; it has no value. 2 AM and 4 AM keep theirs (the fold stays).
  it('leaves an empty overnight hour empty while the folded next-morning hour keeps its value', () => {
    const times = [26 * 60 + 5, 26 * 60 + 25, 26 * 60 + 45, 4 * 60 + 39, 4 * 60 + 49, 4 * 60 + 59];
    expect(adaptiveMedianHeadwayInWindow(times, 26 * 60, 3)).toBe(20);
    expect(adaptiveMedianHeadwayInWindow(times, 27 * 60, 3)).toBeNull();
    expect(adaptiveMedianHeadwayInWindow(times, 28 * 60, 3)).toBe(10);
  });
});

describe('resolveTerminalHeadway', () => {
  // Shared terminal (illustrative — well-sampled branch, terminal-computed value is the combined
  // frequency of multiple routes converging on the same stop, which looks better than this
  // branch's real frequency). With a well-sampled branchHw, the ratchet must protect it.
  it('protects a well-sampled branch headway from a falsely-better shared-terminal value', () => {
    expect(resolveTerminalHeadway(10, 15, 60)).toBe(15);
  });

  // Rennes route 55 (Sunday), issue #263: branchHw=121 came from only 4 trips all day and was
  // stale/noisy; every stop including the terminal actually shows 60. The ratchet must not
  // block this correction just because the branch's own number happens to be higher.
  it('lets the terminal-computed value win when the branch headway is too thinly sampled', () => {
    expect(resolveTerminalHeadway(60, 121, 4)).toBe(60);
  });

  it('always prefers the terminal-computed value when it is worse (higher) than the branch, regardless of sample size', () => {
    expect(resolveTerminalHeadway(30, 10, 2)).toBe(30);
    expect(resolveTerminalHeadway(30, 10, 60)).toBe(30);
  });

  it('falls through to the terminal-computed value when there is no branch headway to compare against', () => {
    expect(resolveTerminalHeadway(45, null, 0)).toBe(45);
  });

  it('respects a custom reliability threshold', () => {
    expect(resolveTerminalHeadway(10, 15, 5, 3)).toBe(15);
    expect(resolveTerminalHeadway(10, 15, 2, 3)).toBe(10);
  });
});

describe('hasGenuineBranchPattern', () => {
  // Rennes route 55 (Sunday): every on-shape stop, including the terminal, showed the same
  // 60min headway — a flat, non-branching route. There's no trunk/branch split for the ratchet
  // to protect, so branchHw=121 (whole-day median off only 4 trips) should not be able to win.
  it('is false for a flat route with no real branch (Rennes 55)', () => {
    expect(hasGenuineBranchPattern(60, Array(19).fill(60))).toBe(false);
  });

  // Draguignan route 01 (Saturday, "KOENIG - HOPITAL"): every on-shape stop, terminal included,
  // showed 40min. branchHw=80 came from a whole-day median across a bursty schedule (paired
  // departures then a long gap) — not a real branch either, same flat signature.
  it('is false for a flat route with an irregular but uniform-across-stops schedule (draguignan 01)', () => {
    expect(hasGenuineBranchPattern(40, Array(55).fill(40))).toBe(false);
  });

  // villeneuve-sur-lot route L6: terminal shows a WORSE headway (39) than the rest of the route
  // (30) — the normal "degrades toward the terminus" pattern Step 4 exists to surface. This is
  // not the shared-terminal-inflation scenario (terminal notably BETTER than the rest), so the
  // ratchet has nothing to protect against here either.
  it('is false when the terminal is worse than the rest of the route, not better', () => {
    expect(hasGenuineBranchPattern(39, Array(14).fill(30))).toBe(false);
  });

  // The scenario the ratchet actually exists for: most of the route shows a real branch-specific
  // headway, but the terminal is shared with other routes and shows a notably better (lower)
  // combined frequency — a genuine trunk/branch split.
  it('is true when the terminal is notably better than the rest of the route (shared-terminal case)', () => {
    expect(hasGenuineBranchPattern(10, Array(12).fill(30))).toBe(true);
  });

  it('defaults to true (keep existing protection) when there is not enough data to tell', () => {
    expect(hasGenuineBranchPattern(30, [])).toBe(true);
  });
});

describe('resolveTerminalPeriodHeadway', () => {
  it('uses a branch-scoped terminal value even when it is more frequent', () => {
    expect(resolveTerminalPeriodHeadway(7, 17, true)).toBe(7);
  });

  it('protects a branch from a better unscoped shared-terminal value', () => {
    expect(resolveTerminalPeriodHeadway(7, 17, false)).toBe(17);
  });
});

describe('computePeriodSustained', () => {
  it('flags a cluster tight against one edge of an otherwise-empty window as not sustained (#299)', () => {
    // TTC Line 1 overnight-style case: 3 departures clustered near the tail of the overnight
    // window [1560,1800], nothing else. Internal gaps alone (5, 5) look clean; the 210-minute
    // void between window start and the first departure is what should fail this.
    // CIV-1764: with nothing before 3:30 these are the day's start-up trips, so overnight has no reading at all.
    const result = computePeriodSustained([1770, 1775, 1780]);
    expect(result.overnight ?? false).toBe(false);
    expect(computePeriodSustained([1570, 1770, 1775, 1780]).overnight).toBe(false);
  });

  it('does not flag a period whose service legitimately starts partway through the window', () => {
    // TTC route 10 AM Peak: 30-min service starting a genuine 60 minutes into the 3-hour
    // [360,540] window. isSustainedHeadway's grace tolerance alone would reject this outright;
    // the boundary-ratio check must be lenient enough not to double-penalize it.
    const result = computePeriodSustained([420, 450, 480, 510, 540]);
    expect(result.amPeak).toBe(true);
  });

  it('still flags a real internal void between two clusters (#281, unchanged)', () => {
    // TTC route 10 midday: gaps [315, 30] already fail isSustainedHeadway's grace tolerance
    // on the internal check alone -- must stay false with the boundary check added.
    const result = computePeriodSustained([
      420, 450, 480, 510, 540, 855, 885, 915, 945, 975, 1005, 1035, 1065, 1095, 1125,
    ]);
    expect(result.midday).toBe(false);
    expect(result.amPeak).toBe(true);
    expect(result.pmPeak).toBe(true);
  });

  it('flags an AM/PM-peak-only branch as not sustained for midday, not just the window edges (#299)', () => {
    // Real TTC route 952 direction 1 (Lawrence) weekday times: a peak-only commuter branch with
    // no midday service at all. Filtered to the midday window [540,900], only the tail of the AM
    // block (543-627) falls inside it -- a clean-looking ~12min internal median with nothing to
    // trip isSustainedHeadway, but a 273-minute trailing void to the window's own end at 900.
    const result = computePeriodSustained([
      435, 447, 459, 471, 483, 495, 507, 519, 531, 543, 555, 567, 579, 591, 603, 615, 627,
      972, 984, 996, 1008, 1020, 1032, 1044, 1056, 1068, 1080, 1092, 1101, 1112, 1123, 1133, 1144,
      1156, 1168, 1180, 1192, 1204,
    ]);
    expect(result.midday).toBe(false);
    expect(result.amPeak).toBe(true);
    expect(result.pmPeak).toBe(true);
  });

  // Issue #297: same overnight service as the computePeriodHeadways test below, but checking
  // that the sustained flag still evaluates correctly against the shifted times (boundary gaps
  // measured against the period's own [start,end], not against where the raw minute value sits).
  it('evaluates sustained correctly for plain-notation overnight service', () => {
    const times: number[] = [];
    for (let t = 120; t <= 360; t += 12) times.push(t); // 2:00-6:00am, 12min, plain notation
    const result = computePeriodSustained(times);
    expect(result.overnight).toBe(true);
  });

  // 2026-08-08: the old grace/violation-count check counted *how many* gaps landed somewhat
  // above the period median, which flagged routes whose frequency legitimately tapers across a
  // multi-hour period even though no single wait was ever bad. Real TTC data hit this constantly.
  it('does not flag a subway direction that legitimately runs faster early in the period than late (real TTC Line 1 evening shape)', () => {
    // Evening [1140,1380]: ~2-3 min headway early, tapering to 4-5 min late. Worst single gap
    // is 5 min against a ~3 min median -- 2 min excess, nowhere near noticeable to a rider.
    const gaps = [
      2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 3, 4, 3, 4, 3, 4, 3, 4, 3, 3, 4, 3, 4, 3,
      4, 3, 4, 3, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 3, 4, 3, 4, 3, 4, 3, 4, 3, 5, 5, 5, 5, 5, 5,
      5, 5, 5, 5, 5, 5, 5,
    ];
    const times = [1140];
    for (const g of gaps) times.push(times[times.length - 1] + g);
    const result = computePeriodSustained(times);
    expect(result.evening).toBe(true);
  });

  it('does not flag a bus direction whose worst gap is only a few minutes past its headway (real TTC 45 shape)', () => {
    // AM Peak [360,540]: steady 8-min headway with one 16-min gap -- 8 min excess, still under
    // the 15-min noticeable-wait floor.
    const gaps = [8, 16, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8];
    const times = [360];
    for (const g of gaps) times.push(times[times.length - 1] + g);
    const result = computePeriodSustained(times);
    expect(result.amPeak).toBe(true);
  });

  it('still flags a bus direction whose worst gap is a large, noticeable jump past its headway', () => {
    // Same 8-min shape, but one gap balloons to 35 min (27 min excess) -- past the floor.
    const gaps = [8, 35, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8];
    const times = [360];
    for (const g of gaps) times.push(times[times.length - 1] + g);
    const result = computePeriodSustained(times);
    expect(result.amPeak).toBe(false);
  });

  // 2026-08-08 follow-up: an excess-minutes-only version of this check (no ratio) still failed,
  // just on the opposite end of the frequency spectrum -- an infrequent route's ordinary
  // last-trip-of-the-night taper clears any reasonable minutes floor on its own.
  it('does not flag an infrequent route winding down toward one longer gap at the end of service (real Bordeaux route 5 shape)', () => {
    // Evening [1140,1380]: gaps grow from 30 to 60 as the route winds down for the night --
    // a normal taper, not a service gap. Worst gap (60) vs. median (~41) is 19 min excess
    // (clears a minutes-only floor) but only 1.46x (well under the 1.7x ratio floor).
    const gaps = [30, 40, 41, 49, 60];
    const times = [1140];
    for (const g of gaps) times.push(times[times.length - 1] + g);
    const result = computePeriodSustained(times);
    expect(result.evening).toBe(true);
  });
});

describe('isSustainedHeadway', () => {
  it('passes when the worst gap is under the noticeable-excess floor', () => {
    expect(isSustainedHeadway([9, 10, 9, 14], 9)).toBe(true); // 14-9=5 excess
  });

  it('fails once the worst gap crosses both the excess and ratio floors', () => {
    expect(isSustainedHeadway([9, 10, 9, 25], 9)).toBe(false); // 25-9=16 excess, 25/9=2.78 ratio
  });

  it('passes when excess clears the floor but the ratio does not (ordinary infrequent-route taper)', () => {
    expect(isSustainedHeadway([30, 40, 41, 49, 60], 41)).toBe(true); // 19 excess, only 1.46 ratio
  });

  it('passes when the ratio clears the floor but excess does not (small headway, small absolute wait)', () => {
    expect(isSustainedHeadway([8, 16, 8, 8], 8)).toBe(true); // 2.0 ratio, only 8 excess
  });
});

describe('computePeriodHeadways — cross-midnight (#297)', () => {
  // CTA Red Line pattern: real, sustained 2-4am service with zero extended-notation departures.
  // Before the #297 fix, "late"/"overnight" only checked raw minutes >=1380, so this returned
  // null despite genuine, frequent overnight service existing in the feed.
  it('surfaces late/overnight headways from plain-notation departures', () => {
    const times: number[] = [];
    for (let t = 60; t <= 300; t += 12) times.push(t); // 1:00am-5:00am, every 12min, plain notation
    const result = computePeriodHeadways(times);
    expect(result.late).toBe(12);
    expect(result.overnight).toBe(12);
  });

  it('does not report late/overnight service that does not exist in either notation', () => {
    const times = [420, 480, 540, 600]; // normal daytime only
    const result = computePeriodHeadways(times);
    expect(result.late).toBeNull();
    expect(result.overnight).toBeNull();
  });

  it('is unaffected for a feed already using extended notation correctly', () => {
    const times = [1500, 1512, 1524, 1536]; // 1:00-1:36am, extended notation
    const result = computePeriodHeadways(times);
    expect(result.late).toBe(12);
  });
});

// Window defaults to GTFS minutes 1560-1800 (2am-6am), maxGap defaults to 60.
describe('nightServiceDepartureTimes', () => {
  it('shifts plain midnight-to-6am departures into the Night Service window', () => {
    const times = [120, 180, 240, 300, 360];
    expect(nightServiceDepartureTimes(times)).toEqual([120, 180, 240, 300, 360, 1560, 1620, 1680, 1740, 1800]);
  });

  it('keeps already-shifted overnight-only departures in the same window', () => {
    const times = [1560, 1620, 1680, 1740, 1800];
    expect(nightServiceDepartureTimes(undefined, times)).toEqual(times);
  });
});

// Window defaults to GTFS minutes 420-1140 (7am-7pm), maxGap defaults to 15. Same boundary-gap
// logic as the night check (shared helper), just a different window/threshold -- see
// Atlas-Editorial research/frequent-service-research-2026-09/CRITERIA.md for why 7am-7pm/15min was chosen.
describe('hasSustainedFrequentService', () => {
  it('is true when every gap, including both boundaries, is exactly 15 minutes', () => {
    const times: number[] = [];
    for (let t = 420; t <= 1140; t += 15) times.push(t);
    expect(hasSustainedFrequentService(times)).toBe(true);
  });

  it('is false when an internal gap exceeds 15 minutes', () => {
    expect(hasSustainedFrequentService([420, 450, 1140])).toBe(false);
  });

  it('is false when the first departure leaves the 7am boundary uncovered', () => {
    expect(hasSustainedFrequentService([500, 515, 530, 1140])).toBe(false);
  });

  it('is false when the last departure leaves the 7pm boundary uncovered', () => {
    expect(hasSustainedFrequentService([420, 435, 450, 1000])).toBe(false);
  });

  it('is false with no departures in the window', () => {
    expect(hasSustainedFrequentService([])).toBe(false);
  });

  it('ignores departures outside the window and dedupes exact duplicates', () => {
    const times: number[] = [300, 420, 420];
    for (let t = 420; t <= 1140; t += 15) times.push(t);
    times.push(1200);
    expect(hasSustainedFrequentService(times)).toBe(true);
  });

  it('respects custom window and gap parameters', () => {
    expect(hasSustainedFrequentService([420, 430, 440], 420, 440, 10)).toBe(true);
    expect(hasSustainedFrequentService([420, 440], 420, 440, 10)).toBe(false);
  });
});

describe('computeResearchFrequentService', () => {
  it('computes each threshold and window independently', () => {
    const daytime15 = Array.from({ length: 49 }, (_, i) => 420 + i * 15);
    const extended30 = Array.from({ length: 35 }, (_, i) => 420 + i * 30);
    expect(computeResearchFrequentService([...daytime15, ...extended30])).toEqual({
      daytime15: true,
      daytime30: true,
      extended15: false,
      extended30: true,
    });
  });

  it('requires coverage at both edges of the selected window', () => {
    const completeDaytime = Array.from({ length: 25 }, (_, i) => 420 + i * 30);
    expect(computeResearchFrequentService(completeDaytime).daytime30).toBe(true);
    expect(computeResearchFrequentService([451, ...completeDaytime.slice(2)]).daytime30).toBe(false);
    expect(computeResearchFrequentService([...completeDaytime, 1410]).extended30).toBe(false);
  });
});

describe('computePeriodMaxGaps (#281)', () => {
  it('exposes the dominant gap without changing the existing median', () => {
    const times = [
      420, 450, 480, 510, 540, 855, 885, 915, 945, 975, 1005, 1035, 1065, 1095, 1125,
    ];
    expect(computePeriodHeadways(times).midday).toBe(173);
    expect(computePeriodMaxGaps(times).midday).toBe(315);
  });

  it('keeps a gap that crosses a period boundary instead of dropping it', () => {
    const result = computePeriodMaxGaps([840, 915, 945, 975]);
    expect(result.midday).toBe(60); // 8:00–9:15, clipped to the 9:00–15:00 window
    expect(result.pmPeak).toBe(30); // the same gap contributes 15 minutes after 9:00, below 30
  });
});

describe('headsignOverlapMinHeadway', () => {
  // TTC 94 eastbound shape (#494): 15 solo stops read this shape's own ~20 min headway, 9 stops
  // overlap with a same-headsign short-turn -- 7 read a clean 10, 2 read 9 from a rounding-drift
  // gap sequence (18x9min, 17x11min -> median 9 at those two stops specifically).
  const solo = Array(15).fill(20);
  const overlapClean = Array(7).fill(10);
  const overlapDrifted = Array(2).fill(9);

  it('takes the median of the overlap section instead of the single noisiest overlap stop', () => {
    expect(headsignOverlapMinHeadway([...solo, ...overlapClean, ...overlapDrifted], 20)).toBe(10);
  });

  it('falls back to the plain minimum with too few overlap stops to trust a median (#448 threshold)', () => {
    expect(headsignOverlapMinHeadway([...solo, 10, 9], 20)).toBe(9);
  });

  it('falls back to the plain minimum when there is no baseline to judge overlap against', () => {
    expect(headsignOverlapMinHeadway([...overlapClean, ...overlapDrifted], null)).toBe(9);
  });

  it('returns null for an empty input', () => {
    expect(headsignOverlapMinHeadway([], 20)).toBeNull();
  });
});

describe('computeHourMaxGaps', () => {
  it('assigns a long gap to the hour where it starts', () => {
    expect(computeHourMaxGaps([19 * 60 + 29, 20 * 60 + 29, 21 * 60 + 29, 22 * 60 + 29], [19, 20, 21, 22])).toEqual({
      19: 60,
      20: 60,
      21: 60,
      22: null,
    });
  });

  it('ignores gaps that start outside the requested hour', () => {
    expect(computeHourMaxGaps([18 * 60 + 59, 20 * 60], [19, 20])).toEqual({ 19: null, 20: null });
  });
});

describe('TIER_RANK', () => {
  it('orders every tier by value, rail 5 and 8 included, then infrequent and span (CIV-152)', () => {
    const order = ['5', '8', '10', '15', '20', '30', '60', 'infrequent', 'span'];
    for (let i = 1; i < order.length; i++) expect(TIER_RANK[order[i]]).toBeGreaterThan(TIER_RANK[order[i - 1]]);
    // Surface tiers keep their relative steps (releaseDiff counts route shifts in steps).
    expect(TIER_RANK['20'] - TIER_RANK['10']).toBe(2);
    expect(TIER_RANK['8']).toBeDefined();
  });
});

describe('headlineWindowValue (same values as the old pasted chains)', () => {
  // The chains this helper replaced, written out in full as the reference.
  const oldChain = (times: number[], typical: boolean, allDay: boolean) =>
    medianHeadwayInWindow(times, 540, 900, 3, typical)
      ?? medianHeadwayInWindow(times, 900, 1140, 3, typical)
      ?? (allDay ? sustainedMedianHeadwayInWindow(times, 360, 1320, 3, undefined, typical) : null);
  const every = (start: number, end: number, gap: number) => {
    const out: number[] = [];
    for (let t = start; t <= end; t += gap) out.push(t);
    return out;
  };
  const samples: Record<string, number[]> = {
    empty: [],
    middayEvery10: every(540, 900, 10),
    pmPeakOnly: every(930, 1130, 15),
    allDayOnly: [370, 700 + 400, 1300],
    thin: [600, 700],
    alternating: [540, 548, 570, 578, 600, 608, 630, 638, 660],
    overnight: every(120, 300, 30),
    holeAtMidday: [545, 560, 880, 895, 1000, 1010, 1030],
  };

  for (const [name, times] of Object.entries(samples)) {
    for (const typical of [false, true]) {
      for (const allDay of [true, false]) {
        it(`${name} (typical=${typical}, allDay=${allDay})`, () => {
          expect(headlineWindowValue(times, { typical, allDay })).toBe(oldChain(times, typical, allDay));
        });
      }
    }
  }

  it('names the windows the pipeline reads', () => {
    expect(HEADLINE_WINDOWS).toEqual({ midday: { start: 540, end: 900 }, pmPeak: { start: 900, end: 1140 }, allDay: { start: 360, end: 1320 } });
    expect(HEADLINE_MIN_DEPARTURES).toBe(3);
  });
});

describe('computeHourDepartureCounts (CIV-1010)', () => {
  it('counts distinct departures per hour, the last hour of the day included, and leaves empty hours out', () => {
    // Hourly at :00 and :18 from 18:00; the day's last departure is 22:18, which maxGapByHour cannot cover.
    const times = [1080, 1098, 1140, 1158, 1200, 1218, 1260, 1278, 1320, 1338, 1338];
    expect(computeHourDepartureCounts(times, [17, 18, 19, 20, 21, 22, 23])).toEqual({ 18: 2, 19: 2, 20: 2, 21: 2, 22: 2 });
    expect(computeHourMaxGaps(times, [22])[22]).toBe(18);
  });
});

describe('departuresInWindow: the one reader of a window\'s departures (CIV-1798)', () => {
  it('folds plain post-midnight times, dedupes, sorts, and keeps or drops the end as asked', () => {
    // 02:04 written plain reads as 26:04; 06:00 is the overnight window's end.
    const times = [360, 124, 124, 1579];
    expect(departuresInWindow(times, 1560, 1800, true)).toEqual([1564, 1579, 1800]);
    expect(departuresInWindow(times, 1560, 1800, false)).toEqual([1564, 1579]);
    expect(departuresInWindow([600, 540, 900], 540, 900, true)).toEqual([540, 600, 900]);
  });
});

describe('two departures a minute apart are one bus: no longest gap (CIV-1721, #1548)', () => {
  const m = (h: number, min = 0) => h * 60 + min;
  it('drops the 1-minute spacing of LA Metro 217\'s doubled school trip (15:32 and 15:33)', () => {
    expect(computePeriodMaxGaps([m(15, 32), m(15, 33)]).pmPeak).toBeNull();
    // The wait across the period still shows.
    expect(computePeriodCoverageHeadways([m(15, 32), m(15, 33)]).pmPeak).toBe(207);
  });

  it('keeps a lone pair further apart: a real wait (St-Lévis 200, 14:22 and 14:51)', () => {
    expect(computePeriodMaxGaps([m(14, 22), m(14, 51)]).midday).toBe(29);
    expect(computePeriodMaxGaps([m(16), m(17)]).pmPeak).toBe(60);
  });

  it('keeps the tail of a regular run that crosses into the period (STM 448, Light RailLink: 8:31, then 9:00 and 9:29)', () => {
    expect(computePeriodMaxGaps([m(8), m(8, 31), m(9), m(9, 29)]).midday).toBe(29);
  });

  it('keeps a short gap with service around it', () => {
    expect(computePeriodMaxGaps([m(14, 50), m(15, 32), m(15, 33)]).pmPeak).toBe(32);
    expect(computePeriodMaxGaps([m(15, 32), m(15, 33), m(15, 34)]).pmPeak).toBe(1);
  });
});

describe('CIV-1764: start-up trips and the pattern pick', () => {
  it('drops a direction\'s 3:30-6:00 start-up trips from Overnight, except inside keepingStartUpTrips', async () => {
    const { withoutStartUpTrips, keepingStartUpTrips } = await import('../headway-utils');
    const { PERIOD_MINUTES } = await import('../../shared/config');
    const { start, end } = PERIOD_MINUTES.overnight;
    // TTC 25 Steeles: 5:36, 5:48, 5:54, 6:00, nothing from 2:00 to 3:30 (GTFS minutes past the service day's midnight).
    const startUp = [29 * 60 + 36, 29 * 60 + 48, 29 * 60 + 54, 30 * 60];
    expect(withoutStartUpTrips(startUp, start, end)).toEqual([]);
    expect(keepingStartUpTrips(() => withoutStartUpTrips(startUp, start, end))).toEqual(startUp);
    // Outside keepingStartUpTrips the rule applies again.
    expect(withoutStartUpTrips(startUp, start, end)).toEqual([]);
  });
});

describe('withNextMorning (CIV-3934, #2147)', () => {
  const hm = (h: number, m: number) => h * 60 + m;
  // MTA B82 weekday toward Starrett City: the evening runs to 1:40 (25:40); the 1:10-4:40 trips are written on the
  // next day's service, at 1:10, 2:20, 3:30 and 4:40.
  const b82 = [hm(1, 10), hm(2, 20), hm(3, 30), hm(4, 40), hm(5, 50), hm(12, 0), hm(23, 45), hm(24, 5), hm(25, 40)];

  it('adds the next morning before 5 AM after the evening, so the bars and the last trip run to 4:40', () => {
    const list = withNextMorning(b82, b82);
    const counts = computeHourDepartureCounts(list, SPARKLINE_HOURS);
    expect(counts).toMatchObject({ 24: 1, 25: 2, 26: 1, 27: 1, 28: 1 });
    expect(computeDepartureSpan(list, SPARKLINE_HOURS)?.last).toBe(hm(28, 40));
    // The day total and the first trip stay the day's own.
    expect(countDayDepartures(b82)).toBe(9);
    expect(computeDepartureSpan(list, SPARKLINE_HOURS)?.first).toBe(computeDepartureSpan(b82, SPARKLINE_HOURS)?.first);
  });

  it('leaves out the next morning\'s start-up trips when nothing runs before 3:30 (CIV-1764)', () => {
    const day = [hm(4, 30), hm(4, 50), hm(6, 0), hm(22, 0)];
    expect(withNextMorning(day, day)).toEqual(day);
  });

  it('adds a lone trip before 2:00 but not the start-up trips after it (CIV-4587)', () => {
    const day = [hm(1, 30), hm(4, 30), hm(4, 50), hm(6, 0), hm(22, 0)];
    expect(withNextMorning(day, day)).toEqual([...day, hm(25, 30)]);
    // A trip from 2:00 up to 3:30 means the night runs through, so its later trips are night service.
    const night = [hm(1, 30), hm(2, 40), hm(4, 30), hm(6, 0), hm(22, 0)];
    expect(withNextMorning(night, night)).toEqual([...night, hm(25, 30), hm(26, 40), hm(28, 30)]);
  });

  it('changes nothing for a day with no trips before 5 AM next morning', () => {
    const day = [hm(6, 0), hm(12, 0), hm(23, 0)];
    expect(withNextMorning(day, [hm(5, 10), hm(6, 0)])).toEqual(day);
  });

  it('reads another day\'s morning only for a row with a night trip of its own before 3:30', () => {
    expect(runsBeforeNightMidpoint([hm(3, 20), hm(12, 0)])).toBe(true);
    // A day short-turn (MTA B82 Saturday to 25 Av, 12:04-18:14) and a start-up morning do not run at night.
    expect(runsBeforeNightMidpoint([hm(12, 4), hm(18, 14)])).toBe(false);
    expect(runsBeforeNightMidpoint([hm(4, 30), hm(23, 50)])).toBe(false);
  });
});
