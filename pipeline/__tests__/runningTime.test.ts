import { describe, expect, it } from 'vitest';
import type { DayName, GtfsData, GtfsRoute } from '../../types/gtfs.js';
import { computeRunningTimes, runningTimePatternsJson, runningTimesJson, runsRange, wholeMinutes, type RunningTimePatterns } from '../runningTime.js';

const ALL: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

type Trip = { id: string; shape?: string; dir?: string; start: number; stops: string[]; minutes: number; service?: string };

function feed(trips: Trip[], frequencies: GtfsData['frequencies'] = []): GtfsData {
  const route: GtfsRoute = { route_id: 'r1', route_short_name: '29', route_type: '3' };
  return {
    agencies: [], routes: [route], stops: [], calendar: [], calendarDates: [], shapes: [], frequencies,
    trips: trips.map(t => ({ route_id: 'r1', service_id: t.service ?? 'wk', trip_id: t.id, direction_id: t.dir === undefined ? '0' : t.dir, shape_id: t.shape ?? 'main' })),
    stopTimes: trips.flatMap(t => t.stops.map((stop, i) => {
      const time = hm(t.start + Math.round((t.minutes * i) / (t.stops.length - 1)));
      return { trip_id: t.id, stop_id: stop, stop_sequence: String(i + 1), arrival_time: time, departure_time: time };
    })),
  } as unknown as GtfsData;
}

function run(gtfs: GtfsData, services = ['wk'], analysisShapes = new Map<string, Set<string>>()) {
  const active = new Map(ALL.map(d => [d, new Set(services)]));
  return computeRunningTimes(gtfs, new Map(gtfs.routes.map(r => [r.route_id, r])), active, analysisShapes);
}

const line = ['a', 'b', 'c', 'd', 'e', 'f'];

describe('scheduled running time (CIV-84)', () => {
  it('takes the median end-to-end minutes by departure hour and by period', () => {
    const trips: Trip[] = [
      ...[480, 490, 500].map((s, i) => ({ id: `am${i}`, start: s, stops: line, minutes: [50, 52, 54][i] })),
      ...[720, 735].map((s, i) => ({ id: `mid${i}`, start: s, stops: line, minutes: 44 })),
    ];
    const rt = run(feed(trips)).get('r1::0::Weekday')!;
    expect(rt.byHour['8']).toBe(52);
    expect(rt.byHour['12']).toBe(44);
    expect(rt.byPeriod.amPeak).toEqual({ median: 52, min: 50, max: 54 });
    expect(rt.loop).toBeUndefined();
  });

  it('leaves out short turns and partial trips instead of letting them pull the median down', () => {
    const trips: Trip[] = [
      ...[480, 490, 500, 510].map((s, i) => ({ id: `full${i}`, start: s, stops: line, minutes: 60 })),
      ...[485, 495, 505].map((s, i) => ({ id: `short${i}`, start: s, stops: line.slice(0, 4), minutes: 30 })),
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(60);
  });

  it('never lets a direction of 2-stop shuttles become the pattern (TTC 52)', () => {
    const trips: Trip[] = [
      ...Array.from({ length: 6 }, (_, i) => ({ id: `shuttle${i}`, start: 480 + i * 5, stops: ['a', 'b'], minutes: 3 })),
      ...[480, 495].map((s, i) => ({ id: `long${i}`, start: s, stops: [...line, 'g', 'h', 'i', 'j'], minutes: 70 })),
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(70);
  });

  it('measures a loop as a full loop and flags it, never halving it', () => {
    const loop = ['hub', 'b', 'c', 'd', 'hub'];
    const rt = run(feed([0, 1, 2].map(i => ({ id: `l${i}`, start: 600 + i * 20, stops: loop, minutes: 40 })))).get('r1::0::Weekday')!;
    expect(rt.loop).toBe(true);
    expect(rt.byHour['10']).toBe(40);
  });

  it('handles trips past midnight in extended GTFS times', () => {
    const rt = run(feed([1500, 1520].map((s, i) => ({ id: `n${i}`, start: s, stops: line, minutes: 35 })))).get('r1::0::Weekday')!;
    expect(rt.byHour['25']).toBe(35);
    expect(rt.byPeriod.late?.median).toBe(35);
  });

  it('applies a frequency template\'s duration to every departure it expands to', () => {
    const gtfs = feed([{ id: 'tmpl', start: 0, stops: line, minutes: 42 }],
      [{ trip_id: 'tmpl', start_time: '07:00:00', end_time: '08:00:00', headway_secs: '600' }]);
    expect(run(gtfs).get('r1::0::Weekday')!.byHour['7']).toBe(42);
  });

  it('shows nothing rather than a guess: one trip an hour, or bad times, give no value', () => {
    const gtfs = feed([{ id: 'only', start: 480, stops: line, minutes: 50 }]);
    expect(run(gtfs).get('r1::0::Weekday')).toBeUndefined();
    // A trip whose end precedes its start is dropped outright.
    const backwards = feed([0, 1].map(i => ({ id: `x${i}`, start: 600 + i * 10, stops: line, minutes: -20 })));
    expect(run(backwards).get('r1::0::Weekday')).toBeUndefined();
  });

  it('counts identical trips under overlapping service_ids once', () => {
    const trips: Trip[] = [
      ...[480, 500].map((s, i) => ({ id: `a${i}`, start: s, stops: line, minutes: 50 })),
      ...[480].map(s => ({ id: 'dup', start: s, stops: line, minutes: 90, service: 'wk2' })),
    ];
    expect(run(feed(trips), ['wk', 'wk2']).get('r1::0::Weekday')!.byHour['8']).toBe(50);
  });

  it('serializes compactly as h (by hour) and p ([median, min, max] by period)', () => {
    const rt = run(feed([480, 490].map((s, i) => ({ id: `t${i}`, start: s, stops: line, minutes: 50 }))));
    expect(runningTimesJson(rt)).toEqual({ 'r1::0::Weekday': { h: { '8': 50 }, p: { amPeak: [50, 50, 50] } }, 'r1::0::Saturday': { h: { '8': 50 }, p: { amPeak: [50, 50, 50] } }, 'r1::0::Sunday': { h: { '8': 50 }, p: { amPeak: [50, 50, 50] } } });
  });

  it('keys a blank direction like shape selection for the lookup, and like route features for output', () => {
    const trips: Trip[] = [
      ...[480, 495].map((s, i) => ({ id: `main${i}`, dir: '', start: s, stops: line, minutes: 55 })),
      // A short turn on another shape: a different terminal pair, so it never joins the main pattern.
      ...[485, 500, 510].map((s, i) => ({ id: `other${i}`, dir: '', shape: 'other', start: s, stops: line.slice(0, 4), minutes: 20 })),
    ];
    // Shape selection keys a blank direction as 'r1::' and picked 'main'; output uses direction '0'.
    const rt = run(feed(trips), ['wk'], new Map([['r1::', new Set(['main'])]]));
    expect(rt.get('r1::0::Weekday')!.byHour['8']).toBe(55);
  });

  it('measures length against the typical trip, so one long interlined trip can\'t move the bar', () => {
    const long = [...line, ...['g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't']];
    const trips: Trip[] = [
      ...[480, 490, 500].map((s, i) => ({ id: `t${i}`, start: s, stops: line, minutes: 40 })),
      { id: 'interlined', start: 470, stops: long, minutes: 120 },
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(40);
  });

  it('takes one stop pattern between the terminals, so express runs don\'t blend with locals', () => {
    const express = ['a', 'c', 'f'];
    const trips: Trip[] = [
      ...[480, 490, 500, 510].map((s, i) => ({ id: `local${i}`, start: s, stops: line, minutes: 50 })),
      ...[485, 495, 505].map((s, i) => ({ id: `express${i}`, start: s, stops: express, minutes: 30 })),
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(50);
  });

  it('counts a one-trip frequency window (TransLoc style) as one trip, not several (#702)', () => {
    // A 42-minute window for a 42-minute trip with a meaningless 900-s headway: one trip, not three.
    const gtfs = feed([{ id: 'tl', start: 480, stops: line, minutes: 42 }],
      [{ trip_id: 'tl', start_time: '08:00:00', end_time: '08:42:00', headway_secs: '900' }]);
    expect(run(gtfs).get('r1::0::Weekday')).toBeUndefined();
  });

  it('keeps a two-terminal route (a ferry) whose every trip has two stops', () => {
    const rt = run(feed([600, 630].map((s, i) => ({ id: `f${i}`, start: s, stops: ['dock1', 'dock2'], minutes: 25 }))));
    expect(rt.get('r1::0::Weekday')!.byHour['10']).toBe(25);
  });

  it('ignores a lone outlier 4x+ the normal length when cutting shuttles', () => {
    const long = Array.from({ length: 25 }, (_, i) => `x${i}`);
    const trips: Trip[] = [
      ...[480, 490, 500, 510].map((s, i) => ({ id: `t${i}`, start: s, stops: line, minutes: 40 })),
      { id: 'interlined', start: 470, stops: long, minutes: 150 },
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(40);
  });

  it('never lets several 2-stop trips win beside a 7-stop line', () => {
    const seven = [...line, 'g'];
    const trips: Trip[] = [
      ...Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, start: 480 + i * 5, stops: ['a', 'b'], minutes: 4 })),
      ...[480, 500].map((s, i) => ({ id: `l${i}`, start: s, stops: seven, minutes: 30 })),
    ];
    expect(run(feed(trips)).get('r1::0::Weekday')!.byHour['8']).toBe(30);
    // Even when the analysis shape is the shuttle's, the full line is measured.
    const shuttleShape = trips.map(t => (t.id.startsWith('s') ? { ...t, shape: 'shuttle' } : t));
    expect(run(feed(shuttleShape), ['wk'], new Map([['r1::0', new Set(['shuttle'])]])).get('r1::0::Weekday')!.byHour['8']).toBe(30);
  });
});


describe('one full pattern under several shape ids (#852)', () => {
  it('pools same-stop trips whatever their shape_id, so a shape per time band still gives every hour', () => {
    // TTC gives the identical Finch to Vaughan run a shape per time band (6-9h, 9-16h, ...).
    const bands = [['s6', 360, 540], ['s9', 540, 960], ['s16', 960, 1140], ['s19', 1140, 1260]] as const;
    const trips: Trip[] = bands.flatMap(([shape, from, to]) => {
      const out: Trip[] = [];
      for (let start = from; start < to; start += 10) out.push({ id: `${shape}-${start}`, shape, start, stops: line, minutes: 50 });
      return out;
    });
    // Only one band's shape is the busiest or the analysis shape: before the fix the other hours were blank.
    const rt = run(feed(trips), ['wk'], new Map([['r1::0', new Set(['s9'])]]));
    const hours = Object.keys(rt.get('r1::0::Weekday')!.byHour).map(Number).sort((a, b) => a - b);
    expect(hours[0]).toBe(6);
    expect(hours[hours.length - 1]).toBe(20);
    expect(rt.get('r1::0::Weekday')!.byHour['7']).toBe(50);
  });
});

describe("trip_time's figures between two stops come in whole minutes (CIV-3632, #2051)", () => {
  it('rounds the median, shortest and longest the way the hour-by-hour figures are rounded', () => {
    // TTC Wilson to Union on Line 1 gave shortest 26.15000000000009 and longest 29.916666666666742 (2026-11-30).
    const runs = [29.25, 26.15000000000009, 29.916666666666742, 29.25];
    expect(runsRange(runs)).toEqual({ typicalMinutes: 29, shortest: 26, longest: 30 });
    expect(Object.values(runsRange(runs)).every(v => v === wholeMinutes(v!))).toBe(true);
  });

  it('leaves whole-minute runs as they are, and gives nulls with no runs', () => {
    // The typical run is the upper of the two middle runs, as trip_time has always given it.
    expect(runsRange([45, 40])).toEqual({ typicalMinutes: 45, shortest: 40, longest: 45 });
    expect(runsRange([])).toEqual({ typicalMinutes: null, shortest: null, longest: null });
  });
});

describe('service patterns for the full-day charts (CIV-3754)', () => {
  const patternsOf = (trips: Trip[]) => {
    const gtfs = feed(trips);
    const out = new Map<string, RunningTimePatterns>();
    computeRunningTimes(gtfs, new Map(gtfs.routes.map(r => [r.route_id, r])), new Map(ALL.map(d => [d, new Set(['wk'])])), new Map(), out);
    return out;
  };

  it('publishes each pattern from the shared terminal, busiest first, and splits the longest trip where the short one ends', () => {
    const trips: Trip[] = [
      ...[480, 495, 510, 525].map((s, i) => ({ id: `full${i}`, start: s, stops: line, minutes: 50 })),
      ...[488, 503, 518].map((s, i) => ({ id: `short${i}`, start: s, stops: line.slice(0, 3), minutes: 20 })),
    ];
    const pat = patternsOf(trips).get('r1::0::Weekday')!;
    expect(pat.patterns.map(p => [p.from, p.to, p.rank])).toEqual([['a', 'f', 0], ['a', 'c', 1]]);
    expect(pat.patterns[0].departuresByHour['8']).toBe(4);
    expect(pat.patterns[1].departuresByHour['8']).toBe(3);
    // 50 minutes over five stretches: the short pattern's end (c) comes 20 minutes out, then 30 more to f.
    expect(pat.stackByHour['8']).toEqual([[1, 20], [0, 30]]);
    const json = runningTimePatternsJson(patternsOf(trips)) as Record<string, { p: { f: string; t: string }[]; s: unknown }>;
    expect(json['r1::0::Weekday'].p[1]).toMatchObject({ f: 'a', t: 'c' });
  });

  it('publishes nothing for a direction with one pattern, and leaves out one-trip runs', () => {
    expect(patternsOf([480, 495, 510].map((s, i) => ({ id: `t${i}`, start: s, stops: line, minutes: 50 }))).size).toBe(0);
    const trips: Trip[] = [
      ...[480, 495, 510].map((s, i) => ({ id: `t${i}`, start: s, stops: line, minutes: 50 })),
      { id: 'odd', start: 500, stops: line.slice(0, 4), minutes: 30 },
    ];
    expect(patternsOf(trips).size).toBe(0);
  });
});

describe('trips joined on some days only (CIV-7637, the TTC 52)', () => {
  // Monday to Wednesday run a joined trip from the airport's first terminal; Thursday's trips, one more than usual and later at night,
  // are left as published, as the weekend's are, so they start at the second.
  const joinedLine = ['t1', 't3', ...line], cutLine = ['t3', ...line], branch = ['w', ...line];
  const hours = [480, 495, 510, 1200];
  const built = (joined: boolean) => {
    const day = (service: string, stops: string[], shape: string, starts: number[]): Trip[] => [
      ...starts.map((start, i) => ({ id: `${service}-${i}`, service, start, stops, shape, minutes: 60 })),
      ...[485, 500].map((start, i) => ({ id: `${service}-w${i}`, service, start, stops: branch, shape: 'branch', minutes: 50 })),
    ];
    const gtfs = feed([...day('wk', joinedLine, 'cut1+cut2', hours), ...day('thu', cutLine, 'cut2', [...hours, 1500, 1510]), ...day('we', cutLine, 'cut2', hours)]);
    gtfs.shapes = [{ id: 'cut1+cut2', points: [], ...(joined ? { joinedFrom: ['cut1', 'cut2'] } : {}) }, { id: 'cut2', points: [] }] as unknown as GtfsData['shapes'];
    const active = new Map(ALL.map(d => [d, new Set([d === 'Thursday' ? 'thu' : d === 'Friday' ? 'none' : d.startsWith('S') ? 'we' : 'wk'])]));
    const patterns = new Map<string, RunningTimePatterns>();
    const times = computeRunningTimes(gtfs, new Map(gtfs.routes.map(r => [r.route_id, r])), active, new Map([['r1::0', new Set(['cut2', 'branch'])]]), patterns);
    return { times, json: runningTimePatternsJson(patterns)! };
  };
  const trips = (p: { n?: Record<string, number> }) => Object.values(p.n ?? {}).reduce((a, b) => a + b, 0);

  it('reads the usual weekday, not the one day left as published', () => {
    const { times, json } = built(true);
    const main = json['r1::0::Weekday'].p!.find(p => p.f !== 'w')!;
    expect([main.f, trips(main)]).toEqual(['t1', 4]);
    expect(main.n?.['25']).toBeUndefined();
    expect(times.get('r1::0::Weekday')!.byHour['8']).toBe(60);
  });

  it('leaves the weekend on its own trips (only the branch colours may move, CIV-7691)', () => {
    const saturday = (joined: boolean) => built(joined).json['r1::0::Saturday'].p!.map(p => ({ ...p, r: 0 }));
    expect(saturday(true)).toEqual(saturday(false));
    expect(saturday(true).map(p => p.f).sort()).toEqual(['t3', 'w']);
  });

  it('changes nothing where no trips were joined', () => {
    expect(built(false).json['r1::0::Weekday'].p!.find(p => p.f !== 'w')!.f).toBe('t3');
  });
});
