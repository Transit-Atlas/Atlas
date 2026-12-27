import { useEffect, useState } from 'react';
import { useNowSec } from '../hooks/useNowSec';
import { getNowDayForTimezone, getNowPeriodForTimezone, NOW_PERIOD, NOW_PERIOD_CHECK_MS, periodWithin, type NowClock, type PeriodSetting } from '../../shared/nowPeriod';
import type { DayType } from '../../shared/dayTypes';
import { metresBetween, type LatLon } from '../../shared/geoDistance';
import type { TimePeriod } from '../../shared/cardTypes';

/** CIV-5080: the plain Now-period rules live in shared/nowPeriod (the MCP and shared/ read them); the React hooks stay here. */
export * from '../../shared/nowPeriod';

/** The period a setting reads, kept current: while it is Now, it moves to the next period when the clock crosses into it. */
export function useNowPeriod(setting: PeriodSetting, timezone?: string | null): TimePeriod {
  const nowMs = useNowSec(NOW_PERIOD_CHECK_MS, [setting, timezone], setting === NOW_PERIOD);
  return setting === NOW_PERIOD ? getNowPeriodForTimezone(timezone, new Date(nowMs)) : setting;
}

/**
 * The service day the shared Now clock reads, kept current while following: the map and History call it only while
 * their Time is Now and their day is unclaimed (see openingDay), so the day rolls at the 6 AM service-day change
 * on a page left open, in the same zone and on the same tick as the Now period. Not following returns the last read.
 */
export function useNowDay(following: boolean, timezone?: string | null): DayType {
  const [clock, setClock] = useState(() => ({ timezone, day: getNowDayForTimezone(timezone) }));
  // A new zone re-reads at once, in this render, so no caller effect can pair the old zone's day with the new zone's period.
  if (clock.timezone !== timezone) setClock({ timezone, day: getNowDayForTimezone(timezone) });
  useEffect(() => {
    if (!following) return;
    const look = () => setClock(prev => {
      const day = getNowDayForTimezone(timezone);
      return prev.day === day && prev.timezone === timezone ? prev : { timezone, day };
    });
    look();
    const id = setInterval(look, NOW_PERIOD_CHECK_MS);
    return () => clearInterval(id);
  }, [following, timezone]);
  return clock.day;
}

/**
 * CIV-4422: useNowPeriod for a picker that lists only some periods (Studio Fleet, Live): while on Now, the period it is now
 * when the list has it, else `fallback`; otherwise the period picked.
 */
export function useNowPeriodWithin<K extends string>(setting: K | typeof NOW_PERIOD, keys: readonly K[], fallback: K, timezone?: string | null): K {
  const clock = useNowPeriod(setting === NOW_PERIOD ? NOW_PERIOD : 'all', timezone);
  return setting === NOW_PERIOD ? periodWithin(clock, keys, fallback) : setting;
}

/** What the shared Now clock needs of an agency: its slug, its zone, and where it is (for nearest). */
export interface NowClockAgency {
  slug: string;
  timezone?: string | null;
  center?: readonly [number, number];
}

/** The nearest agency in `slugs` to the map centre, by its zone; with no centre point, the first by slug. Null when none has a zone. */
function nearestZone(agencies: ReadonlyArray<NowClockAgency>, slugs: readonly string[], centre: LatLon | null): string | null {
  let best: { slug: string; timezone: string; distance: number } | null = null;
  for (const slug of slugs) {
    const agency = agencies.find(a => a.slug === slug);
    if (!agency?.timezone) continue;
    const distance = centre && agency.center ? metresBetween(centre, { lat: agency.center[0], lon: agency.center[1] }) : 0;
    if (!best || distance < best.distance || (distance === best.distance && agency.slug < best.slug)) {
      best = { slug: agency.slug, timezone: agency.timezone, distance };
    }
  }
  return best?.timezone ?? null;
}

/**
 * The one clock every "Now" on the map, in History and in Compare reads: the open agency's zone, else the nearest agency
 * at the map's centre, else the nearest agency in view. Never the viewer's own clock, and never the zone of an agency
 * opened earlier (callers pass the agency open now). Null when no agency is open, at the centre or in view: Now is then
 * greyed out, and the period it would have read is 'all' (nowPeriodOrAll).
 */
export function nowTimezone(agencies: ReadonlyArray<NowClockAgency>, { openSlug = null, centreSlugs = [], inViewSlugs = [], centre = null }: {
  openSlug?: string | null;
  centreSlugs?: readonly string[];
  inViewSlugs?: readonly string[];
  centre?: LatLon | null;
} = {}): string | null {
  const open = openSlug ? agencies.find(a => a.slug === openSlug) : undefined;
  if (open?.timezone) return open.timezone;
  return nearestZone(agencies, centreSlugs, centre) ?? nearestZone(agencies, inViewSlugs, centre);
}

/**
 * The period a Now setting draws: the clock period in its zone, or 'all' where there is no zone to read. The hooks above
 * fall back to the viewer's clock with no zone (other pages read them that way); the map, History and Compare drop that
 * fallback here, so their Now never reads the viewer's clock.
 */
export function nowPeriodOrAll(setting: PeriodSetting, timezone: string | null | undefined, clockPeriod: TimePeriod): TimePeriod {
  return setting === NOW_PERIOD && !timezone ? 'all' : clockPeriod;
}

/** CIV-7422: the period picking Now gives on this clock, kept current. A menu's Now row reads it, whatever is picked. */
export function useNowRowPeriod({ timezone, needsZone, within }: NowClock): TimePeriod {
  const clock = useNowPeriod(NOW_PERIOD, timezone);
  const period = needsZone ? nowPeriodOrAll(NOW_PERIOD, timezone, clock) : clock;
  return within ? periodWithin(period, within.keys, within.fallback) : period;
}
