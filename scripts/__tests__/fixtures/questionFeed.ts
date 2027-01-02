/** A small made-up timetable for the test question generator's tests (CIV-6875, CIV-8180). */
import type { GtfsData } from '../../../types/gtfs';
import { readFeed } from '../../question-generator/feed';
import type { Ctx } from '../../question-generator/kit';
import { TEMPLATES } from '../../question-generator/templates';
import { seededRandom } from '../../../shared/seededRandom';

export const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
export type T = { id: string; route: string; service?: string; dir: string; stops: string[]; start: number; pickup?: Record<string, string> };
export const MON = '20270104', SAT = '20270109', SUN = '20270110';
/** Stops A to F a kilometre apart, trips ten minutes a stop. */
export function gtfs(trips: T[], extra: Partial<GtfsData> = {}): GtfsData {
  const days = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0' };
  return {
    routes: [...new Set(trips.map(t => t.route))].map(r => ({ route_id: r, route_short_name: r, route_long_name: '', route_type: '3' })),
    trips: trips.map(t => ({ trip_id: t.id, route_id: t.route, service_id: t.service ?? 'wk', direction_id: t.dir, trip_headsign: '' })),
    stops: ['A', 'B', 'C', 'D', 'E', 'F'].map((s, i) => ({ stop_id: s, stop_name: `${s} St`, stop_lat: String(43 + i / 100), stop_lon: '-79' })),
    stopTimes: trips.flatMap(t => t.stops.map((s, i) => ({ trip_id: t.id, stop_id: s, stop_sequence: String(i), arrival_time: clock(t.start + i * 10), departure_time: clock(t.start + i * 10), pickup_type: t.pickup?.[s] ?? '0' }))),
    calendar: [{ service_id: 'wk', ...days, start_date: '20261201', end_date: '20270630' }, { service_id: 'sat', ...Object.fromEntries(Object.keys(days).map(d => [d, d === 'saturday' ? '1' : '0'])), start_date: '20261201', end_date: '20270630' }],
    calendarDates: [], ...extra,
  } as unknown as GtfsData;
}
export const every = (route: string, dir: string, stops: string[], starts: number[], service?: string): T[] => starts.map(start => ({ id: `${route}-${dir}-${stops.at(-1)}-${service ?? ''}${start}`, route, dir, stops, start, service }));
/** Read once: readFeed empties the timetable's stop times as it goes, so a second read of the same one has no routes. */
const readAlready = new WeakMap<GtfsData, ReturnType<typeof readFeed>>();
export const read = (g: GtfsData) => readAlready.get(g) ?? readAlready.set(g, readFeed(g, '20261221', '20270315')).get(g)!;
export const ctx = (g: GtfsData, seed = 1): Ctx => { const feed = read(g); return { agency: 'Test Transit', feed, routes: feed.routes, today: MON, random: seededRandom(seed), dates: { Weekday: [0, 1, 2, 3, 4].map(i => feed.addDays(MON, i)), Saturday: [SAT], Sunday: [SUN] } }; };
/** A template's questions over many seeds. */
export const many = (id: string, g: GtfsData, seeds = 300) => Array.from({ length: seeds }, (_, s) => TEMPLATES.find(t => t.id === id)!.draw(ctx(g, s + 1))).filter(d => d != null);
/** Draws until the template gives something, over a few seeds. */
export const draw = (id: string, g: GtfsData) => { for (let s = 1; s < 60; s++) { const d = TEMPLATES.find(t => t.id === id)!.draw(ctx(g, s)); if (d) return d; } return null; };
