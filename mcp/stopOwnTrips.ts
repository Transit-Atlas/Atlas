/**
 * CIV-6045 (Atlas-Internal#1868): stop_frequency's words for a route with trips at a stop but no number in a part of the day came
 * from the route card, which counts the whole route's trips: TTC 320 at stop 11902 read "10 trips from 1–2 AM" where 3 leave, and
 * "3 trips from 6–7 AM" where every trip ends. They now count the trips that leave the stop, from the published timetable.
 */
import { noNumberRowLabel } from '../shared/noticeCopy';
import { isHourInPeriod } from '../shared/rules/periods';
import { loneTripWords } from '../shared/keptRowWords';
import { periodWithHours, type PeriodKey } from '../shared/config';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { directionSplit, onPeriodClock, type DirectionTrip } from './tripData';

interface StopRoute { route: string; destinations: readonly unknown[]; allDestinations?: Record<string, string> }
interface StopCard { routes: StopRoute[]; servedWithoutDepartures?: string[]; servedWithoutDeparturesNote?: string }

/**
 * `noNumber`: the route and part of the day of each such figure, `own` how many of this stop's buses its words count already. `departures`: the stop's own, null when none could be read;
 * `oneStop` says one stop was read, so null with a timetable means none leave. `timetableRoutes`: the timetable's name for each route (timetableRouteNames); a
 * route it doesn't name, or a stop it couldn't read, keeps the card's words.
 */
export function stopOwnTrips<T extends StopCard>(card: T, noNumber: ReadonlyArray<{ route: string; period: PeriodKey; own?: number }>, departures: ReadonlyArray<{ byRoute?: ReadonlyMap<string, readonly number[]>; trips?: readonly DirectionTrip[] }> | null, timetableRoutes: ReadonlyMap<string, string> | null, oneStop: boolean): T {
  if (!noNumber.length || !timetableRoutes || (!departures && !oneStop)) return card;
  const word = noNumberRowLabel({ nightView: false });
  const noneLeave: string[] = [];
  const routes = card.routes.flatMap(r => {
    const mine = noNumber.filter(n => n.route === r.route);
    if (!mine.length || !timetableRoutes.has(r.route)) return [r];
    const starts = (departures ?? []).flatMap(d => [...(d.byRoute?.get(timetableRoutes.get(r.route)!) ?? [])]).map(onPeriodClock);
    const trips = (departures ?? []).flatMap(d => (d.trips ?? []).filter(t => t.route === timetableRoutes.get(r.route)));
    const all = { ...r.allDestinations };
    for (const { period, own } of mine) {
      const here = starts.filter(m => isHourInPeriod(Math.floor(m / 60), period));
      const label = periodWithHours(period);
      if (own) {
        // CIV-7449: the app's stop card words, which count this stop's buses already (buildStopRoutes); the directions are added to them.
        // Never where the two counts differ: this one has each trip's first call only, the words a second on its way back (CIV-6721).
        const here = trips.filter(t => isHourInPeriod(Math.floor(onPeriodClock(t.start) / 60), period)), split = here.length === own ? directionSplit(here) : null;
        if (split) all[label] = `${all[label]}, ${split}`;
      } else if (!here.length) delete all[label];
      // "Irregular" counts nothing, so it stays (CIV-3136).
      else if (all[label] !== word) {
        const split = directionSplit(trips.filter(t => isHourInPeriod(Math.floor(onPeriodClock(t.start) / 60), period)));
        all[label] = `${loneTripWords(here, period, word)}${split ? `, ${split}` : ''}`;
      }
    }
    const { allDestinations: _card, ...rest } = r;
    if (Object.keys(all).length) return [{ ...rest, allDestinations: all }];
    if (r.destinations.length) return [rest];
    noneLeave.push(r.route);
    return [];
  });
  const without = [...(card.servedWithoutDepartures ?? []), ...noneLeave];
  return { ...card, ...(noneLeave.length ? { servedWithoutDepartures: without, servedWithoutDeparturesNote: MCP_ANSWER_NOTES.servedWithoutDepartures(without) } : {}), routes };
}
