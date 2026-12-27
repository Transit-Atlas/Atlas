/**
 * How many minutes of recordings each day of an agency's Live archive holds, for its coverage (shared/liveCoverage.ts).
 *
 * CIV-6370: a finished day's count never changes, so coverage.json keeps it and a run lists only what came after the last one
 * kept. Listing every recording an agency ever had cost a billed listing per 1,000 files, for every agency, every day.
 * A saved count that is missing or can't be read means everything is listed, as before. If the way a day is counted
 * (snapshotsPerDay) ever changes, or old recordings are deleted by hand or put back, rename `savedDays` so every day is counted again.
 */
import { daysAfter } from '../shared/routeMetrics';
import { snapshotsPerDay } from '../shared/liveArchiveDay';
import { recordedSlots, slotFileDays } from '../shared/liveSlotFiles';
import { LIVE_V2_PREFIX } from '../shared/liveSlots';
import { LIVE_RAW_DELETE_RULE_ON, LIVE_RAW_KEPT_DAYS } from '../shared/rules/live';

export type SavedDays = Record<string, number>;

/** The last day whose count is kept: the two latest days are always read again, in case a late file or the day's list came after the run. */
const lastSettledDay = (today: string) => daysAfter(today, -2);

/** The counts an earlier run kept, without the days the delete rule has reached; null when there are none to go on from. */
export function usableSavedDays(coverage: unknown, today: string, deleteRuleOn: boolean = LIVE_RAW_DELETE_RULE_ON): SavedDays | null {
  const saved = (coverage as { savedDays?: unknown } | null)?.savedDays;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  const all = Object.entries(saved);
  if (!all.length || all.some(([d, n]) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isInteger(n) || n <= 0 || d > lastSettledDay(today))) return null;
  const kept = all.filter(([d]) => !deleteRuleOn || d > daysAfter(today, -LIVE_RAW_KEPT_DAYS));
  return kept.length ? Object.fromEntries(kept) : null;
}

/** The counts to keep for the next run. */
export const daysToSave = (counts: ReadonlyMap<string, number>, today: string): SavedDays =>
  Object.fromEntries([...counts].filter(([d]) => d <= lastSettledDay(today)).sort(([a], [b]) => (a < b ? -1 : 1)));

export interface DayCountStore {
  /** Every key under a prefix, or only those after `startAfter`. Each 1,000 is a billed listing. */
  listV1(prefix: string, startAfter?: string): Promise<string[]>;
  listV2(prefix: string, startAfter?: string): Promise<string[]>;
  /** A v2 object's text, or null when there is none. */
  getV2(key: string): Promise<string | null>;
}

export async function agencyDayCounts(o: {
  slug: string; onRecorder: boolean; today: string; saved: SavedDays | null; store: DayCountStore;
  /** The days' lists, shared by every agency of a run. */
  dayLists?: Parameters<typeof recordedSlots>[4];
}): Promise<Map<string, number>> {
  const { slug, today, saved, store } = o;
  const last = saved ? Object.keys(saved).sort().at(-1)! : null;
  // "~" sorts after every file name, so each listing starts at the first file of the day after the last one kept.
  const newer = (prefix: string) => [prefix, last ? `${prefix}${last}/~` : undefined] as const;
  const v2 = new Set<string>();
  if (o.onRecorder) {
    // Its own files, on slot-file days too: one that answered late has a file there before (or without) a place in the day's list.
    for (const k of await store.listV2(...newer(`${LIVE_V2_PREFIX}/${slug}/`))) v2.add(k);
    for (const day of slotFileDays(Date.parse(`${today}T23:59:59Z`) / 1000)) {
      if (last && day <= last) continue;
      for (const r of await recordedSlots(slug, day, async () => [], store.getV2, o.dayLists)) v2.add(r.key);
    }
  }
  const v1 = await store.listV1(...newer(`positions/${slug}/`));
  return new Map([...Object.entries(saved ?? {}), ...snapshotsPerDay([...v2], v1)]);
}
