import { NOW_PERIOD, getNowPeriodForTimezone, resolvePeriodSetting, type PeriodSetting } from './nowPeriod';
import { type TimePeriod } from '../hooks/useIntervalStats';
import { type HistoryView } from '../../shared/historyYearMap';
import { FEATURES } from '../../shared/config';
import { HISTORY_VIEW_URL, linkUpdate, readLink } from '../../shared/urlSchema';
import { openingDay } from './openingDay';

/** The period History opens on (CIV-1097): the current one, from the same helper the map opens on. */
export function historyDefaultPeriod(now: Date = new Date()): TimePeriod {
  return getNowPeriodForTimezone(null, now);
}

/**
 * History's Frequency (All), Time (the default period) and day when nothing else says otherwise. CIV-1433: with the
 * day picker on, the day is the map's own opening day (openingDay: saved day, else today); with it off, Weekday.
 */
export function historyDefaultView(now: Date = new Date(), dayPicker: boolean = FEATURES.historyDayPicker): HistoryView {
  return { period: historyDefaultPeriod(now), maxHeadway: Infinity, day: dayPicker ? openingDay(null, now.getTime()) : 'Weekday' };
}

/**
 * CIV-1646: the day picker shows (and `hday` applies) only when the flag is on and the open agency's History data has
 * weekend values. Nothing open yet (null) counts as yes: the choice is made per agency once one opens.
 */
export function historyDayPickerShown(agencyHasWeekend: boolean | null, flag: boolean = FEATURES.historyDayPicker): boolean {
  return flag && agencyHasWeekend !== false;
}

/** The view History and its chips use: the picked day only while the picker is shown, else Weekday (the pick is kept for the next agency). */
export function historyEffectiveView(view: HistoryView, dayPickerShown: boolean): HistoryView {
  return dayPickerShown || view.day === 'Weekday' ? view : { ...view, day: 'Weekday' };
}

/**
 * History's Frequency and Time in the link, in the map's own params and format (h, p), so a map link
 * and a History link read the same (CIV-392, CIV-389). h is "all" or minutes; p is a period key. Both are
 * always written: the map reads a missing h as its 60 default while History's default is All, and a
 * missing p as the current period. p=now is History's Now, which follows the clock (CIV-4422). A link without p (every older History link, or one saying "all", the
 * all-day view History no longer has) opens on the default period (CIV-1097).
 * CIV-1425: with the day picker on, History's day is its own `hday`, always written like the map's `day`; a link
 * without it opens on the map's opening day (CIV-1433, openingDay). With it off, `hday` is neither read nor written
 * and History stays on Weekday.
 */
export function parseHistoryView(search: string | URLSearchParams, now: Date = new Date(), dayPicker: boolean = FEATURES.historyDayPicker): HistoryView {
  const link = readLink(search, HISTORY_VIEW_URL);
  return { period: resolvePeriodSetting(link.period ?? NOW_PERIOD, null, now), maxHeadway: link.headway ?? Infinity, day: dayPicker ? openingDay(link.day, now.getTime()) : 'Weekday' };
}

/** CIV-4422: History's Time as the link holds it: Now (p=now, or no p) or the period picked. */
export function historyPeriodSetting(search: string | URLSearchParams): PeriodSetting {
  return readLink(search, HISTORY_VIEW_URL).period ?? NOW_PERIOD;
}

/** `followsNow` writes p=now (CIV-4422): History's Time is on Now, so a shared link opens on Now too. */
export function encodeHistoryView(view: HistoryView, dayPicker: boolean = FEATURES.historyDayPicker, followsNow = false): { h: string; p: string; hday?: string | null } {
  const period: PeriodSetting = followsNow ? NOW_PERIOD : view.period;
  return dayPicker
    ? linkUpdate(HISTORY_VIEW_URL, { headway: view.maxHeadway, period, day: view.day }) as { h: string; p: string; hday: string | null }
    : linkUpdate(HISTORY_VIEW_URL, { headway: view.maxHeadway, period }) as { h: string; p: string };
}
