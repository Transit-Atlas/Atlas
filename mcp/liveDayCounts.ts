/**
 * How many minutes of recordings each day of an agency's Live archive holds, for its coverage (shared/liveCoverage.ts).
 *
 * CIV-6370: a finished day's count never changes, so coverage.json keeps it and a run lists only what came after the last one
 * kept. Listing every recording an agency ever had cost a billed listing per 1,000 files, for every agency, every day.
 * A saved count that is missing or can't be read means everything is listed, as before. If the way a day is counted
 * (snapshotsPerDay) ever changes, rename `savedDays` so the old counts are not used.
 */
import { daysAfter } from '../shared/routeMetrics';
import { snapshotsPerDay } from '../shared/liveArchiveDay';
import { recordedSlots, slotFileDays, type RecordedSlot } from '../shared/liveSlotFiles';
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
  listV2(prefix: string): Promise<string[]>;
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
  const v1Prefix = `positions/${slug}/`;
  const slots = async (day: string, list: (prefix: string) => Promise<RecordedSlot[]>) => (await recordedSlots(slug, day, list, store.getV2, o.dayLists)).map(r => r.key);
  const v2 = new Set<string>();
  if (o.onRecorder) {
    if (last) {
      const list = async (prefix: string) => (await store.listV2(prefix)).map(key => ({ key, size: 0 }));
      for (let day = daysAfter(last, 1); day <= today; day = daysAfter(day, 1)) for (const k of await slots(day, list)) v2.add(k);
    } else {
      for (const k of await store.listV2(`${LIVE_V2_PREFIX}/${slug}/`)) v2.add(k);
      for (const day of slotFileDays(Date.parse(`${today}T23:59:59Z`) / 1000)) for (const k of await slots(day, async () => [])) v2.add(k);
    }
  }
  // "~" sorts after every file name, so this starts at the first file of the day after.
  const v1 = await store.listV1(v1Prefix, last ? `${v1Prefix}${last}/~` : undefined);
  return new Map([...Object.entries(saved ?? {}), ...snapshotsPerDay([...v2], v1)]);
}
