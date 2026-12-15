import { useEffect, useState } from 'react';
import { getNowPeriodForTimezone, NOW_PERIOD, NOW_PERIOD_CHECK_MS, periodWithin, type PeriodSetting } from '../../shared/nowPeriod';
import type { TimePeriod } from '../../shared/cardTypes';

/** CIV-5080: the plain Now-period rules live in shared/nowPeriod (the MCP and shared/ read them); the React hooks stay here. */
export * from '../../shared/nowPeriod';

/** The period a setting reads, kept current: while it is Now, it moves to the next period when the clock crosses into it. */
export function useNowPeriod(setting: PeriodSetting, timezone?: string | null): TimePeriod {
  const [clockPeriod, setClockPeriod] = useState(() => getNowPeriodForTimezone(timezone));
  useEffect(() => {
    if (setting !== NOW_PERIOD) return;
    const look = () => setClockPeriod(getNowPeriodForTimezone(timezone));
    look();
    const id = setInterval(look, NOW_PERIOD_CHECK_MS);
    return () => clearInterval(id);
  }, [setting, timezone]);
  return setting === NOW_PERIOD ? clockPeriod : setting;
}

/**
 * CIV-4422: useNowPeriod for a picker that lists only some periods (Studio Fleet, Live): while on Now, the period it is now
 * when the list has it, else `fallback`; otherwise the period picked.
 */
export function useNowPeriodWithin<K extends string>(setting: K | typeof NOW_PERIOD, keys: readonly K[], fallback: K, timezone?: string | null): K {
  const clock = useNowPeriod(setting === NOW_PERIOD ? NOW_PERIOD : 'all', timezone);
  return setting === NOW_PERIOD ? periodWithin(clock, keys, fallback) : setting;
}

/**
 * CIV-5794 (Ryan, on Studio Live Halifax at 7:22 PM there: "what is wrong here": the map's Time read "Now · PM peak", the
 * viewer's Toronto clock, while the card read Evening): the timezone Now reads on the map, the one the agencies at the map's
 * centre share (centreAgencySlugs). Where they differ, or none is there, null: the viewer's own clock.
 */
export function centreTimezone(agencies: ReadonlyArray<{ slug: string; timezone?: string | null }>, centreSlugs: readonly string[]): string | null {
  const zones = new Set(centreSlugs.map(slug => agencies.find(a => a.slug === slug)?.timezone).filter((z): z is string => !!z));
  return zones.size === 1 ? [...zones][0] : null;
}
