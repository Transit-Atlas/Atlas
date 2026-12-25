/** CIV-7522: which night an early bus belongs to. Shapes named after real routes hold made-up trips. */
import { describe, expect, it } from 'vitest';
import { nightsJoined, timesAtStop, type DayTrip, type NightInput, type TripList } from '../serviceNight';

const at = (clock: string) => { const [h, m] = clock.split(':').map(Number); return h * 60 + m; };
const list = (day: string, clocks: string, path = 'A>B'): DayTrip[] => clocks.split(' ').filter(Boolean).map(c => ({ id: `${day} ${c}`, start: at(c), path }));
const ALL: TripList[] = ['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday'];
const read = (trips: Partial<Record<TripList, string>>, more: Partial<NightInput> = {}) =>
  nightsJoined({ trips: Object.fromEntries(Object.entries(trips).map(([day, clocks]) => [day, list(day, clocks)])), feedDays: new Set(ALL), ...more });
const clock = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const clocksOf = (trips: { start: number }[]) => trips.map(t => clock(t.start)).join(' ');
const starts = (day: { trips: { start: number }[] }) => clocksOf(day.trips);
/** The stop is this many minutes along every trip. */
const stopAt = (min: number) => ({ id }: { id: string }) => [at(id.split(' ')[1]) + min];

const OWL = '0:30 1:30 2:30 3:30 4:30 5:30';

describe('which night a bus belongs to', () => {
  it('an all-night route: each night takes the morning after it (CTA 60, SEPTA 57 on Sunday)', () => {
    const d = read({ Weekday: `${OWL} 12:00`, Saturday: '0:40 2:40 4:40 12:00', Sunday: '0:50 2:50 4:50 12:00', Monday: '0:35 2:35 4:35 12:00' });
    expect(starts(d.Weekday)).toBe('12:00 24:30 25:30 26:30 27:30 28:30 29:30');
    expect(starts(d.Saturday)).toBe('12:00 24:50 26:50 28:50');
    expect(starts(d.Sunday)).toBe('12:00 24:35 26:35 28:35'); // the real Monday, not the typical weekday
  });

  it("an owl that doesn't run on Mondays: Sunday has no night", () => {
    const d = read({ Weekday: `${OWL} 12:00`, Saturday: `${OWL} 12:00`, Sunday: `${OWL} 12:00`, Monday: '12:00' });
    expect(starts(d.Sunday)).toBe('12:00');
    expect(d.Saturday.trips).toHaveLength(7);
  });

  it("a day that starts at 5:36 keeps its start (TTC 25), and only the trips before 2:00 are the night's (MTA B82)", () => {
    const steeles = read({ Weekday: '5:36 12:00 23:50', Saturday: '5:36 12:00', Sunday: '5:50 12:00', Monday: '5:36 12:00' });
    for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) expect(steeles[day].gaveAway).toEqual([]);
    expect(starts(steeles.Weekday)).toBe('5:36 12:00 23:50');
    const tail = read({ Weekday: '0:20 1:59 2:00 5:10 12:00', Monday: '12:00' });
    expect(starts(tail.Weekday)).toBe('12:00 24:20 25:59 26:00 29:10'); // 2:00 itself is night service
    expect(starts(read({ Weekday: '0:20 1:59 3:30 5:10 12:00' }).Weekday)).toBe('3:30 5:10 12:00 24:20 25:59'); // 3:30 isn't
  });

  it('5:59 is the night, 6:00 the new day', () => {
    expect(starts(read({ Weekday: '2:30 5:59 6:00' }).Weekday)).toBe('6:00 26:30 29:59');
  });

  it('one direction can run at night while the other starts its day (TransLink 14)', () => {
    expect(starts(read({ Weekday: '2:10 3:10 5:20 12:00' }).Weekday)).toBe('12:00 26:10 27:10 29:20');
    expect(starts(read({ Weekday: '5:20 12:00' }).Weekday)).toBe('5:20 12:00');
  });

  it('trips written past 24:00 are already on their night, and say it runs at night for the morning after', () => {
    const d = read({ Weekday: '12:00 24:30 26:30 27:30', Saturday: '12:00 24:40 26:40', Sunday: '5:15 12:00', Monday: '12:00' });
    expect(starts(d.Weekday)).toBe('12:00 24:30 26:30 27:30');
    expect(starts(d.Saturday)).toBe('12:00 24:40 26:40 29:15');
    expect(starts(d.Sunday)).toBe('12:00');
  });

  it('a bus written both ways counts once; two buses in one minute, or on two paths, both count', () => {
    const both = read({ Saturday: '12:00 24:52', Sunday: '0:52 12:00' });
    expect(both.Saturday.trips.map(t => t.id)).toEqual(['Saturday 12:00', 'Saturday 24:52']);
    expect(starts(both.Sunday)).toBe('12:00');
    expect(starts(read({ Weekday: '0:52 0:52 12:00 24:52' }).Weekday)).toBe('12:00 24:52 24:52');
    const paths = nightsJoined({ trips: { Saturday: list('Saturday', '12:00 24:52'), Sunday: list('Sunday', '0:52', 'A>C') }, feedDays: new Set(ALL) });
    expect(starts(paths.Saturday)).toBe('12:00 24:52 24:52');
  });

  describe('Friday into Saturday', () => {
    it("Saturday's early buses are Friday's night, and a Weekday row counts the weekday's own morning for it", () => {
      const d = read({ Weekday: '0:52 2:30 12:00', Saturday: '0:52 1:20 2:30 3:00 12:00', Sunday: '12:00' });
      expect(starts(d.Weekday)).toBe('12:00 24:52 26:30');
      expect(starts(d.Saturday)).toBe('12:00');
    });

    it('a route that runs at night only on Fridays: they stay on Saturday, kept apart, so no bus is lost', () => {
      const d = read({ Weekday: '6:30 12:00', Saturday: '0:52 2:30 12:00', Sunday: '12:00' });
      expect(starts(d.Weekday)).toBe('6:30 12:00');
      expect(starts(d.Saturday)).toBe('12:00');
      expect(clocksOf(d.Saturday.stayed)).toBe('0:52 2:30');
    });

    it("night buses on Friday and Saturday nights only: Saturday's own night never holds Friday's buses too", () => {
      const d = read({ Weekday: '6:30 12:00', Saturday: '0:52 2:30 5:50 12:00', Sunday: '0:52 2:30 12:00', Monday: '6:30' });
      expect(starts(d.Saturday)).toBe('12:00 24:52 26:30');
      expect(clocksOf(d.Saturday.stayed)).toBe('0:52 2:30 5:50');
      expect(timesAtStop(d.Saturday, stopAt(15)).map(clock)).toEqual(['6:05', '12:15', '25:07', '26:45']);
      expect(d.Sunday.stayed).toEqual([]);
    });

    it('a weekday with only a late last bus takes the ones before 2:00, not the owls', () => {
      expect(starts(read({ Weekday: '0:20 12:00', Saturday: '0:20 2:30 4:30 12:00', Sunday: '12:00' }).Saturday)).toBe('12:00');
      expect(clocksOf(read({ Weekday: '0:20 12:00', Saturday: '0:20 2:30 4:30 12:00', Sunday: '12:00' }).Saturday.stayed)).toBe('2:30 4:30');
    });
  });

  it('nothing moves on a morning that may be missing trips, or to a day the route does not run', () => {
    const trips = { Weekday: '12:00', Saturday: '12:00', Sunday: `${OWL} 12:00` };
    expect(starts(read(trips, { incomplete: new Set(['Sunday']) }).Saturday)).toBe('12:00');
    const alone = read({ Sunday: `${OWL} 12:00` });
    expect(alone.Saturday.trips).toEqual([]);
    expect(starts(alone.Sunday)).toBe('12:00');
    expect(clocksOf(alone.Sunday.stayed)).toBe(OWL);
  });

  it("a feed with no service on the next day at all: the day's own morning stands in", () => {
    const d = read({ Saturday: `${OWL} 12:00` }, { feedDays: new Set(['Saturday']) });
    expect(starts(d.Saturday)).toBe('12:00 24:30 25:30 26:30 27:30 28:30 29:30');
  });

  it('a feed with no Monday: Sunday takes no morning, not even its own, and keeps the buses written past 24:00', () => {
    const noMonday = { feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday']) };
    const d = read({ Weekday: `${OWL} 12:00`, Saturday: `${OWL} 12:00`, Sunday: `${OWL} 12:00 24:40 26:40` }, noMonday);
    expect(starts(d.Sunday)).toBe('12:00 24:40 26:40');
    expect(starts(d.Saturday)).toBe('12:00 24:30 25:30 26:30 27:30 28:30 29:30');
    const alone = read({ Sunday: `${OWL} 12:00` }, { feedDays: new Set<TripList>(['Sunday']) });
    expect(starts(alone.Sunday)).toBe('12:00');
    expect(clocksOf(alone.Sunday.stayed)).toBe(OWL);
  });

  it.each([[true], [false]])('every bus is on exactly one day, whatever the lists (the feed has a Monday: %s)', hasMonday => {
    const clocks = ['0:10', '0:52', '1:59', '2:30', '3:30', '5:50', '6:00', '12:00', '24:52', '26:10', '29:50'];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 400; i++) {
      const some = () => clocks.filter(() => next() < 0.45).join(' ');
      const trips: Partial<Record<TripList, string>> = { Weekday: some(), Saturday: some(), Sunday: some(), ...(hasMonday ? { Monday: some() } : {}) };
      const d = read(trips, hasMonday ? {} : { feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday']) });
      if (!hasMonday) expect(d.Sunday.trips.filter(t => t.from !== 'Sunday' || t.shift)).toEqual([]);
      // No day holds two nights: what stayed from the night before is never beside its own night's buses.
      for (const x of Object.values(d)) expect(x.trips.filter(t => t.start < 210)).toEqual([]);
      for (const [day, eve] of [['Weekday', 'Weekday'], ['Saturday', 'Weekday'], ['Sunday', 'Saturday']] as const) {
        const allNight = [...list(eve, trips[eve]!).map(t => t.start - 1440), ...list(day, trips[day]!).map(t => t.start)].some(t => t >= 120 && t < 210);
        if (allNight) expect(d[day].trips.filter(t => t.start < 360), `${day} in ${JSON.stringify(trips)}`).toEqual([]);
      }
      const counted = Object.values(d).flatMap(x => [...x.trips, ...x.stayed].map(t => `${t.from}|${t.id}`));
      expect(new Set(counted).size).toBe(counted.length);
      for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) for (const t of list(day, trips[day]!)) {
        if (counted.includes(`${day}|${t.id}`)) continue;
        // Not counted by name: the night before holds it as its own copy, or (Friday's night) counts the weekday's instead.
        const held = day === 'Saturday' ? d.Weekday.trips.some(x => x.start >= 1440) : d[day === 'Sunday' ? 'Saturday' : 'Weekday'].trips.some(x => x.start === t.start + 1440);
        expect(held, `${day} ${t.id} in ${JSON.stringify(trips)}`).toBe(true);
      }
    }
  });
});

describe("a stop's own buses", () => {
  it('from 6:00 at the stop, a bus that set off at 5:50 is the new day\'s, once', () => {
    const d = read({ Weekday: '2:30 5:50 12:00', Saturday: '2:30 5:50 12:00', Sunday: '2:30 5:50 12:00', Monday: '12:00' });
    expect(timesAtStop(d.Saturday, stopAt(5)).map(clock)).toEqual(['12:05', '26:35', '29:55']);
    expect(timesAtStop(d.Saturday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20', '26:50']);
    expect(timesAtStop(d.Sunday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20']);
    expect(timesAtStop(d.Weekday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20', '26:50']);
  });

  it('the same for a trip written 29:50, also when the next day lists it too', () => {
    const d = read({ Saturday: '12:00 26:30 29:50', Sunday: '12:00' });
    expect(timesAtStop(d.Saturday, stopAt(20)).map(clock)).toEqual(['12:20', '26:50']);
    expect(timesAtStop(d.Sunday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20']);
    const both = read({ Saturday: '12:00 26:30 29:50', Sunday: '5:50 12:00' });
    expect(timesAtStop(both.Sunday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20']);
  });

  it("a Friday bus written 29:50 is on Saturday's list at a stop it reaches after 6:00, once, and on none before it; a Sunday one is on none", () => {
    const d = read({ Weekday: '12:00', Friday: '12:00 26:30 29:50', Saturday: '12:00', Sunday: '12:00 29:50', Monday: '12:00' });
    expect(timesAtStop(d.Saturday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20']);
    expect(timesAtStop(d.Saturday, stopAt(5)).map(clock)).toEqual(['12:05']);
    expect(timesAtStop(d.Weekday, stopAt(20)).map(clock)).toEqual(['12:20']);
    expect(starts(d.Saturday)).toBe('12:00'); // the day's own total goes by when a bus sets off
    const both = read({ Weekday: '12:00', Friday: '29:50', Saturday: '5:50 12:00' });
    expect(timesAtStop(both.Saturday, stopAt(20)).map(clock)).toEqual(['6:10', '12:20']);
    expect(timesAtStop(read({ Friday: '29:50', Saturday: '12:00' }, { incomplete: new Set<TripList>(['Friday']) }).Saturday, stopAt(20)).map(clock)).toEqual(['12:20']);
  });

  it('a night written wholly past 24:00 ends with its real last bus (TTC 305 to Broadview Station, weekday: 15 trips, last 5:06 AM)', () => {
    const d = read({ Weekday: '25:01 25:30 26:00 26:15 26:30 26:45 27:00 27:15 27:30 27:45 28:00 28:15 28:30 28:45 29:06' });
    expect(d.Weekday.trips).toHaveLength(15);
    expect(d.Weekday.trips.at(-1)!.start).toBe(at('29:06'));
    expect(timesAtStop(d.Weekday, stopAt(0)).at(-1)).toBe(at('29:06'));
  });

  it('a repeating timetable gives all its buses one id: each is placed and read once', () => {
    const trips = [140, 170, 200, 720].map(start => ({ id: 'T', start, path: 'A>B' }));
    const { Weekday } = nightsJoined({ trips: { Weekday: trips }, feedDays: new Set(ALL) });
    expect(timesAtStop(Weekday, t => [t.start - t.shift + 5]).map(clock)).toEqual(['12:05', '26:25', '26:55', '27:25']);
  });

  it("counts only the trips the stop's row does", () => {
    const d = read({ Weekday: '2:30 3:10 12:00' });
    expect(timesAtStop(d.Weekday, ({ id }) => (id.endsWith('3:10') ? [at('3:15')] : []))).toEqual([at('27:15')]);
  });
});
