/**
 * Atlas-Internal#2073 (CIV-6859): the routes whose rows count no trip in a part of the day though the timetable has one leaving
 * in it (BC Ferries' 5:15 AM sailing to Duke Point), as route_frequency and route_standards read it. The one place
 * night_service and routes_at_frequency find them.
 */
import { PERIOD_MINUTES, type PeriodKey } from '../shared/config';
import { NIGHT_MIDPOINT_MIN } from '../shared/rules/periods';
import { dayFirstAfterNightTail, startsMayBeNightTail } from '../shared/timetable';
import type { DayType } from '../shared/rules/days';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import * as trips from './tripData';

type Listed = Awaited<ReturnType<typeof data.routeList>>[number];

export async function timetableOnlyRoutes(slug: string, list: readonly Listed[], day: DayType, period: PeriodKey): Promise<Set<Listed>> {
  // CIV-7013: a list's figures are made without the timetable's starts, so a route they only say still leaves some stops (stillRunning) is
  // looked up as route_frequency does, its trips written past 6 AM of the next day too (TTC 301's 6:08 AM).
  const none = list.filter(r => ['no service', MCP_ANSWER_NOTES.stillRunning].includes(r.figures[period].shown));
  const leaves = await Promise.all(none.map(async r => {
    const starts = await trips.routeTripStarts(slug, r.routeIds, day);
    return data.hasTripIn(starts, [period]) || (r.figures[period].shown === MCP_ANSWER_NOTES.stillRunning && !!data.nextMorningStarts(starts, period)?.length);
  }));
  return new Set(none.filter((_, i) => leaves[i]));
}

/**
 * CIV-7336: when the first of a route's trips from 2 to 6 AM leaves, where every one of them is the morning's (Kingston 1: 5:30 and 5:52 AM); null where
 * one belongs to the night before, however the timetable writes it (2:10 or 26:10), or leaves by 3:30, the night's middle (CIV-1764).
 */
export async function morningOnlyFirst(slug: string, route: Listed, day: DayType): Promise<number | null> {
  const starts = await trips.routeTripStarts(slug, route.routeIds, day), first = !starts?.length ? null : startsMayBeNightTail(starts) ? dayFirstAfterNightTail(starts) : Math.min(...starts);
  const night = PERIOD_MINUTES.overnight, then = (starts ?? []).filter(t => trips.onPeriodClock(t) >= night.start && trips.onPeriodClock(t) < night.end);
  return first != null && then.length > 0 && then.every(t => t >= first && t < night.start && trips.onPeriodClock(t) >= NIGHT_MIDPOINT_MIN) ? Math.min(...then) : null;
}

/** routesMeeting with those routes among someTripsOnly, so a list for a part of the day names every route route_frequency gives trips in it. */
export async function routesMeetingWithTimetable(a: Parameters<typeof data.routesMeeting>[0], day: DayType, period: PeriodKey, every: number) {
  const [res, list] = await Promise.all([data.routesMeeting(a, day, period, every), data.routeList(a, day)]);
  const leaves = await timetableOnlyRoutes(a.slug, list, day, period);
  const same = new Set([...leaves].map(r => `${r.name}|${r.longName}`));
  const extra = [...leaves].map(r => ({ route: r.name, longName: r.longName, mode: r.mode, ...r.figures[period], shown: MCP_ANSWER_NOTES.timetableOnlyTrips }));
  return { ...res, someTripsOnly: [...res.someTripsOnly.filter(r => !same.has(`${r.route}|${r.longName}`)), ...extra] };
}
