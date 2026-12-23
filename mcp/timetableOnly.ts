/**
 * Atlas-Internal#2073 (CIV-6859): the routes whose rows count no trip in a part of the day though the timetable has one leaving
 * in it (BC Ferries' 5:15 AM sailing to Duke Point), as route_frequency and route_standards read it. The one place
 * night_service and routes_at_frequency find them.
 */
import type { PeriodKey } from '../shared/config';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as trips from './tripData';

type Listed = Awaited<ReturnType<typeof data.routeList>>[number];

export async function timetableOnlyRoutes(slug: string, list: readonly Listed[], day: DayType, period: PeriodKey): Promise<Set<Listed>> {
  const none = list.filter(r => r.figures[period].shown === 'no service');
  const leaves = await Promise.all(none.map(async r => data.hasTripIn(await trips.routeTripStarts(slug, r.routeIds, day), [period])));
  return new Set(none.filter((_, i) => leaves[i]));
}

/** routesMeeting with those routes among someTripsOnly, so a list for a part of the day names every route route_frequency gives trips in it. */
export async function routesMeetingWithTimetable(a: Parameters<typeof data.routesMeeting>[0], day: DayType, period: PeriodKey, every: number) {
  const [res, list] = await Promise.all([data.routesMeeting(a, day, period, every), data.routeList(a, day)]);
  const extra = [...await timetableOnlyRoutes(a.slug, list, day, period)].map(r => ({ route: r.name, longName: r.longName, mode: r.mode, ...r.figures[period], shown: MCP_ANSWER_NOTES.timetableOnlyTrips }));
  return { ...res, someTripsOnly: [...res.someTripsOnly, ...extra] };
}
