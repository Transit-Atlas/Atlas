/**
 * Which Weekday direction-0 feature speaks for a route in a v1 History snapshot (CIV-1081). The writers keep the one
 * with the smallest headway and store its period values. A short-turn pattern can win that and carry no period value
 * at all (Brampton 1 "Downtown Terminal": headline 27, every period null, beside Queen East's 29 with midday 29), which
 * blanked the route's periods in History. A feature with period values now beats one with none; otherwise the
 * smallest headway still wins, so only routes whose pick had no period value change. The swap never lowers the
 * headline: the old pick won on the smaller headway, so the feature that replaces it has the same or a larger one.
 */
import type { HeadwayByPeriod } from '../shared/config.js';

const hasPeriodValue = (byp: HeadwayByPeriod | null | undefined): boolean =>
  !!byp && Object.values(byp).some(v => typeof v === 'number' && Number.isFinite(v));

export function historyHeadlineWins(
  candidate: { headway: number; headwayByPeriod?: HeadwayByPeriod | null },
  incumbent: { headway: number; headwayByPeriod?: HeadwayByPeriod | null } | undefined,
): boolean {
  if (!incumbent) return true;
  const c = hasPeriodValue(candidate.headwayByPeriod);
  const i = hasPeriodValue(incumbent.headwayByPeriod);
  if (c !== i) return c;
  return candidate.headway < incumbent.headway;
}

/** A route's headline in a v1 History snapshot: its Weekday direction-0 headway and that feature's tier, name and periods. */
export interface WeekdayHeadline { headway: number; tier: string | null; routeLongName?: string; headwayByPeriod?: HeadwayByPeriod }

/**
 * Each route's headline from its Weekday direction-0 features, keyed by `keyOf` (CIV-5209: the backfills and the refresh
 * each copied this loop). `pick` 'periods' is historyHeadlineWins above; 'smallest' is the CDTA and GCRTA backfills' older
 * rule (the smallest headway, with no period values kept). A route's long name carries over from an earlier pick when the
 * winner has none.
 */
export function weekdayHeadlines(
  features: ReadonlyArray<{ properties: Record<string, unknown> }>,
  keyOf: (p: Record<string, unknown>) => string | null | undefined,
  pick: 'periods' | 'smallest' = 'periods',
): Record<string, WeekdayHeadline> {
  const current: Record<string, WeekdayHeadline> = {};
  for (const f of features) {
    const p = f.properties;
    if (p.day !== 'Weekday' || p.directionId !== 0) continue;
    const sn = keyOf(p);
    if (!sn) continue;
    const h = p.headway != null ? Number(p.headway) : null;
    if (h == null) continue;
    const t = p.tier != null ? String(p.tier) : null;
    const ln = p.routeLongName ? String(p.routeLongName) : undefined;
    if (pick === 'smallest') {
      if (!current[sn] || h < current[sn].headway) current[sn] = { headway: h, tier: t, routeLongName: ln ?? current[sn]?.routeLongName };
      continue;
    }
    const byp = p.headwayByPeriod as HeadwayByPeriod | undefined;
    // CIV-1081: a feature with period values beats one with none.
    if (historyHeadlineWins({ headway: h, headwayByPeriod: byp }, current[sn])) {
      current[sn] = { headway: h, tier: t, routeLongName: ln ?? current[sn]?.routeLongName, headwayByPeriod: byp ?? undefined };
    }
  }
  return current;
}
