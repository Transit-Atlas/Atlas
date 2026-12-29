/** The MCP's answer notes for what today's date runs (CIV-7507). Part of MCP_ANSWER_NOTES (answerNotes.ts), which every tool reads. */
import { countOf } from '../shared/overflowText';
import { longMonthDay } from '../shared/dateText';
import { DAYS_SUNDAY_FIRST, dayInSentence, type DayType } from '../shared/rules/days';

/** "Friday, December 25" from a YYYYMMDD service date. */
const dayOfDate = (ymd: string) => `${DAYS_SUNDAY_FIRST[new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay()]}, ${longMonthDay(ymd)}`;

export const TODAY_NOTES = {
  /** CIV-7507 (Strategy, 2026-12-25): what today's date runs, said before any figure. `figures` is the day the figures given are for. */
  dateNoService: (who: string, vehicles: string, date: string) => `${who} has no ${vehicles} on ${dayOfDate(date)}.`,
  dateOtherDay: (who: string, date: string, day: DayType, own: DayType) => `On ${dayOfDate(date)}, ${who} runs its ${dayInSentence(day)} timetable, not its ordinary ${dayInSentence(own)} one.`,
  leftOutUnknown: (who: string, vehicles: string) => `Atlas can't tell what ${who} runs today, so its ${vehicles} aren't in this number.`,
  leftOutOtherDay: (who: string, vehicles: string, date: string, day: DayType, read: DayType) => `On ${dayOfDate(date)}, ${who} runs its ${dayInSentence(day)} timetable and this number is for a ${dayInSentence(read)}, so its ${vehicles} aren't in it.`,
  leftOutToo: (vehicles: string) => `Its ${vehicles} aren't in this number.`,
  onlyOneAgency: (who: string) => `These figures are ${who}'s alone, not the agencies' together. Name the agency left out, and why.`,
  dateDiffers: (who: string, date: string, own: DayType) => `${who}'s timetable for ${dayOfDate(date)} isn't its ordinary ${dayInSentence(own)} one.`,
  dateOrdinary: (date: string, own: DayType) => `${dayOfDate(date)} runs the ordinary ${dayInSentence(own)} timetable, by the dates in the agency's own file.`,
  dateUnknown: (who: string, s: { date: string; own: DayType; ended?: string; starts?: string; holiday?: true }) => `${s.holiday ? `${dayOfDate(s.date)} is a public holiday, but ${who}'s timetable lists its ordinary ${dayInSentence(s.own)} service` : s.ended ? `The timetable Atlas has for ${who} ended on ${longMonthDay(s.ended)}` : s.starts ? `The timetable Atlas has for ${who} starts on ${longMonthDay(s.starts)}` : `Atlas has not read which service ${who} runs on ${dayOfDate(s.date)}`}, so Atlas can't tell what runs today.`,
  dateRouteTrips: (date: string, day: DayType, trips: number, dayTrips: number) => `On ${dayOfDate(date)} this route's timetable has ${countOf(trips, 'trip')}, not the ${dayTrips} of its ordinary ${dayInSentence(day)}.`,
  dateRouteOtherTimes: (date: string) => `On ${dayOfDate(date)} this route has its usual number of trips, but at different times.`,
  dateRouteTimes: (date: string, day: DayType, at: { first: string; last: string }) => `On ${dayOfDate(date)} this route's timetable differs from its ordinary ${dayInSentence(day)}: its first trip that date leaves at ${at.first} and its last at ${at.last}.`,
  dateRouteUnknown: (date: string, day: DayType) => `Atlas can't tell which trips this route has on ${dayOfDate(date)}, because the agency's timetable for that date differs from its ordinary ${dayInSentence(day)}. These are the ordinary ${dayInSentence(day)}'s figures.`,
  dateTheseAre: (day: DayType) => `These are its ordinary ${dayInSentence(day)}'s figures.`,
  dateRoutesOut: (names: string, more: number) => `No trips that date: ${names}${more ? ` and ${more} more` : ''}.`,
  dateRoutesDiffer: (n: number, names: string | null) => `${countOf(n, 'other route')} ${n === 1 ? 'has' : 'have'} a different number of trips, or a different first or last trip, that date${names ? `: ${names}` : ''}.`,
  dateFiguresAre: (day: DayType) => `Say that first. The figures here are its ordinary ${dayInSentence(day)}'s: give them only as that, never as now's or today's.`,
  dateFiguresOther: (day: DayType) => `The figures here are the ${dayInSentence(day)} timetable's.`,
} as const;
