/** The MCP's answer notes for routes_near. Part of MCP_ANSWER_NOTES (answerNotes.ts), which every tool reads. */
import { dayPlural, type DayType } from '../shared/rules/days';
import { joinList } from '../shared/overflowText';

export const NEAR_NOTES = {
  /** CIV-7339 (Strategy, 2026-12-25): a route that stops here at other times is named, so nobody thinks Atlas missed it. */
  nearNotLeaving: (routes: readonly string[], day: DayType, hours: string | null, readOn?: string | null) => `The ${joinList(routes)} ${routes.length === 1 ? "doesn't" : "don't"} leave from these stops on ${dayPlural(day)}${hours ? ` from ${hours}` : ''}${day === 'Weekday' && readOn ? `, by ${readOn}'s timetable` : ''}. Say so, and give no wait for ${routes.length === 1 ? 'it' : 'them'} here.`,
  /** CIV-7339: a stop's own schedule beside the whole routes'. */
  nearAtStop: "A schedule that ends with a stop's name is that stop's own, the busiest of the ones listed for the route: it comes less often there than the route's own figure, or for fewer hours. Give it as that stop's.",
  // atlasData/stopsNear.ts
  // #1677 (CIV-5336 U15): Line 1's 1:20 AM last trip, from its first stop, was given as the time at Bloor-Yonge.
  // #1750: routes_near "now" reads one service day, so the note names that day's field (weekdayService on a weekday).
  /** Atlas-Internal#2108, #2137. */
  nearScheduleWholeRoute: "Each schedule here is the whole route's, not the listed stop's, unless it ends with a stop's name. Where several branches of a route share these stops, vehicles come more often than it says (the Canada Line downtown: every 8 on each branch, every 4 together). Before you say which route is most frequent here, or how often one comes at these stops, call stop_frequency and give its figure, all destinations together where it has one.",
};
