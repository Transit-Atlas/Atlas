/**
 * CIV-7530 (Strategy, 2026-12-27): where nobody can board at the stop a line is read at (its last stop, or one that only lets people off), every time
 * on the line is an arrival. Each is given as when the same trip leaves the first stop people can board it at, so a line never mixes the two: Halifax's
 * Woodside ferry read "until 6:34 PM", when its 6:22 sailing gets in. Where the times no longer run in order or the wait doesn't fit them, they are left out.
 */
import { nearMissGrace } from '../../shared/rules/frequency';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { clockTime } from '../../shared/timeText';
import { serviceClockMinutes } from './serviceSpan';

/** A direction's trips that call at a stop nobody can board at: when each gets there, and when and where people can first board it. */
export interface Leaving { trips: ReadonlyArray<{ there: number; leaves: number; from: string }> }

const CLOCK = String.raw`\d{1,2}(?::\d{2})?[ \u00a0][AP]M`;
const TIMES = new RegExp(CLOCK, 'g');

/** Whether two times are one minute on the clock, whichever day of the file they are written in. */
export const sameMinute = (a: number, b: number): boolean => { const apart = Math.abs(a - b) % MINUTES_PER_DAY; return Math.min(apart, MINUTES_PER_DAY - apart) < 1; };

/** The trip behind a time a line gives at that stop, with when it leaves, on that time's own clock. The last to leave where several get there together. */
export function leavingFor(leaving: Leaving, time: number): { at: number; stop: string } | null {
  // Some files give half minutes, and a line gives whole ones.
  const same = leaving.trips.filter(t => sameMinute(time, t.there));
  if (!same.length) return null;
  const trip = same.reduce((a, b) => (b.there - b.leaves < a.there - a.leaves ? b : a));
  return { at: time - (trip.there - trip.leaves), stop: trip.from };
}

const onClock = (text: string, from: number): number | null => { const m = serviceClockMinutes(text.replace('\u00a0', ' ')); return m == null ? null : m < from ? m + MINUTES_PER_DAY : m; };

/** A line's words without their times ("every 16 min from 7:10 PM until 8:56 PM" is "every 16 min"). */
export const withoutTimes = (value: string): string => value
  .replace(new RegExp(`^(?:At|\\d+ trips from) .+?, then (?=every )`), '')
  .replace(new RegExp(` (?:from|until|to) (?:[\\d:]+(?:[ \\u00a0][AP]M)?\\u2060?–\\u2060?)?${CLOCK}`, 'g'), '');

/** The typical wait between times inside a window, or null with fewer than two. A wait the line names as a gap is left out. */
function typicalWait(times: readonly number[], start: number, end: number, gap: number | null): number | null {
  const inside = times.filter(t => t >= start - 0.5 && t <= end + 0.5).sort((a, b) => a - b);
  const waits = inside.slice(1).map((t, i) => t - inside[i]);
  if (gap != null && waits.length > 1) { const at = waits.reduce((best, w, i) => (Math.abs(w - gap) < Math.abs(waits[best] - gap) ? i : best), 0); waits.splice(at, 1); }
  return waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null;
}

/** Each "every N" of a line with the hours it holds for. */
function spacings(value: string, start: number, end: number): Array<{ low: number; high: number; from: number; until: number }> {
  const found = [...value.matchAll(new RegExp(`every (\\d+)(?:–(\\d+))?(?: min)?(?: from (${CLOCK}))?(?: until (${CLOCK}))?`, 'g'))]
    .map(m => ({ low: Number(m[1]), high: Number(m[2] ?? m[1]), from: m[3] ? onClock(m[3], start) : null, until: m[4] ? onClock(m[4], start) : null }));
  return found.map((s, i) => ({ low: s.low, high: s.high, from: s.from ?? (i ? found[i - 1].until : null) ?? start, until: s.until ?? found[i + 1]?.from ?? end }));
}

/**
 * A line's words with each time when its trip leaves. `day`: the direction's first and last inside the part of the day, there and leaving, where the line
 * runs from or to them. `stops`: where those trips leave from, in order. Null where a time has no trip, the times no longer run in order, or the wait
 * doesn't fit them: then the line gives no times.
 */
export function leavingWords(value: string, part: { start: number; end: number }, leaving: Leaving, day: { there: [number, number]; leaves: [number, number] }): { value: string; stops: string[] } | null {
  if (new RegExp(`\\d\\u2060?–\\u2060?${CLOCK}`).test(value)) return null;
  const stops: string[] = [], at: number[] = [];
  let lost = false;
  let said = value.replace(TIMES, text => {
    const time = onClock(text, part.start), leaves = time == null ? null : leavingFor(leaving, time);
    if (!leaves) { lost = true; return text; }
    stops.push(leaves.stop); at.push(leaves.at);
    return clockTime(leaves.at);
  });
  if (lost || at.some((t, i) => i > 0 && t <= at[i - 1])) return null;
  // A first trip that leaves before the part of the day starts: the line runs from its start.
  const first = new RegExp(`^(every [\\d–]+ min) from ${CLOCK}`);
  if (at.length && at[0] <= part.start) { if (!first.test(said)) return null; said = said.replace(first, '$1'); at.shift(); stops.shift(); }
  if (at.some(t => t <= part.start || t >= part.end)) return null;
  const gap = Number(/with one (\d+) min gap/.exec(value)?.[1] ?? NaN), named = Number.isFinite(gap) ? gap : null;
  const was = spacings(value, ...day.there), now = spacings(said, ...day.leaves);
  const there = leaving.trips.flatMap(t => [t.there, t.there + MINUTES_PER_DAY]), leaves = leaving.trips.flatMap(t => [t.leaves, t.leaves + MINUTES_PER_DAY]);
  const fits = now.every((s, i) => {
    const before = typicalWait(there, was[i].from, was[i].until, named), after = typicalWait(leaves, s.from, s.until, named);
    if (after == null) return before == null;
    const near = before == null ? [Infinity, 0] : [before - nearMissGrace(before), before + nearMissGrace(before)];
    return after >= Math.min(s.low - nearMissGrace(s.low), near[0]) && after <= Math.max(s.high + nearMissGrace(s.high), near[1]);
  });
  return fits ? { value: said, stops } : null;
}
