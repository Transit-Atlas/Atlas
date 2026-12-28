/**
 * How many minutes of recordings each day of an agency's Live archive holds, for its coverage (shared/liveCoverage.ts).
 *
 * CIV-6370: a finished day's count never changes, so coverage.json keeps it and a run lists only what came after the last one
 * kept. Listing every recording an agency ever had cost a billed listing per 1,000 files, for every agency, every day.
 * A saved count that is missing or can't be read means everything is listed, as before. If the way a day is counted
 * (snapshotsPerDay) ever changes, or old recordings are put back, rename `savedDays` so every day is counted again.
 *
 * CIV-7845: a day whose recordings were made into one file is counted from that day's record (which can hold a few the recorder's own
 * list missed), so the count stays right when the
 * recordings themselves are deleted (CIV-7193). `positions/` files are still listed: no day's file holds those.
 */
import { daysAfter } from '../shared/routeMetrics';
import { keySec, snapshotsPerDay } from '../shared/liveArchiveDay';
import { DAY_RECORD_PREFIX, dayRecordKeys, type DayRecord } from '../shared/liveDayRecord';
import { recordedSlots, slotFileDays } from '../shared/liveSlotFiles';
import { LIVE_V2_PREFIX } from '../shared/liveSlots';
import { LIVE_RAW_DELETE_RULE_ON, LIVE_RAW_KEPT_DAYS } from '../shared/rules/live';

export type SavedDays = Record<string, number>;

/** The last day whose count is kept: the two latest days are always read again, in case a late file or the day's list came after the run. */
const lastSettledDay = (today: string) => daysAfter(today, -2);

/** Whether the delete rule, if it is on, has left a day's recordings. */
const stillKept = (day: string, today: string, deleteRuleOn: boolean = LIVE_RAW_DELETE_RULE_ON): boolean => !deleteRuleOn || day > daysAfter(today, -LIVE_RAW_KEPT_DAYS);

/** The counts an earlier run kept, without the days the delete rule has reached; null when there are none to go on from. */
export function usableSavedDays(coverage: unknown, today: string, deleteRuleOn: boolean = LIVE_RAW_DELETE_RULE_ON): SavedDays | null {
  const saved = (coverage as { savedDays?: unknown } | null)?.savedDays;
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  const all = Object.entries(saved);
  if (!all.length || all.some(([d, n]) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isInteger(n) || n <= 0 || d > lastSettledDay(today))) return null;
  const kept = all.filter(([d]) => stillKept(d, today, deleteRuleOn));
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

/** The day records read so far in a run: one listing, and one read a day, for every agency together. */
export interface DayRecords { list: Promise<string[]> | null; days: Map<string, Promise<DayRecord | null>> }
/** Each day's record after the last day kept. A read that failed is forgotten, so it fails one agency's count and not the rest of the run's. */
async function recordsAfter(last: string | null, today: string, store: DayCountStore, read: DayRecords): Promise<Array<[string, DayRecord]>> {
  if (!read.list) { const list = store.listV2(DAY_RECORD_PREFIX); read.list = list; list.catch(() => { if (read.list === list) read.list = null; }); }
  const keys = [...dayRecordKeys(await read.list)].filter(([d]) => (!last || d > last) && stillKept(d, today));
  const got = await Promise.all(keys.map(async ([day, key]) => {
    let record = read.days.get(day);
    if (!record) {
      read.days.set(day, record = store.getV2(key).then(t => JSON.parse(t ?? 'null') as DayRecord | null));
      record.catch(() => read.days.delete(day));
    }
    return [day, await record] as const;
  }));
  return got.flatMap(([day, record]): Array<[string, DayRecord]> => (record ? [[day, record]] : []));
}

export async function agencyDayCounts(o: {
  slug: string; onRecorder: boolean; today: string; saved: SavedDays | null; store: DayCountStore;
  /** The days' lists, shared by every agency of a run. */
  dayLists?: Parameters<typeof recordedSlots>[4];
  /** The days' records, shared the same way. */
  dayRecords?: DayRecords;
}): Promise<Map<string, number>> {
  const { slug, today, saved, store } = o;
  const last = saved ? Object.keys(saved).sort().at(-1)! : null;
  // "~" sorts after every file name, so each listing starts at the first file of the day after the last one kept.
  const newer = (prefix: string) => [prefix, last ? `${prefix}${last}/~` : undefined] as const;
  const v2 = new Set<string>(), fromRecord = new Map<string, { minutes: number; first: number }>();
  if (o.onRecorder) {
    // Its own files, on slot-file days too: one that answered late has a file there before (or without) a place in the day's list.
    for (const k of await store.listV2(...newer(`${LIVE_V2_PREFIX}/${slug}/`))) v2.add(k);
    for (const day of slotFileDays(Date.parse(`${today}T23:59:59Z`) / 1000)) {
      if (last && day <= last) continue;
      for (const r of await recordedSlots(slug, day, async () => [], store.getV2, o.dayLists)) v2.add(r.key);
    }
    for (const [day, record] of await recordsAfter(last, today, store, o.dayRecords ?? { list: null, days: new Map() })) {
      const { minutes, first } = record.files[slug] ?? {};
      if (minutes && first) fromRecord.set(day, { minutes, first });
    }
  }
  const v1 = await store.listV1(...newer(`positions/${slug}/`));
  const listed = snapshotsPerDay([...v2], v1), v2Days = new Set([...v2].map(k => k.split('/').at(-2)));
  for (const [day, { minutes, first }] of fromRecord) {
    // The old recorder's files from before the first of these count too, as in a listing; the first one's own minute is in both.
    const whole = minutes - 1 + snapshotsPerDay([`${LIVE_V2_PREFIX}/${slug}/${day}/${first}.json`], v1.filter(k => k.split('/').at(-2) === day && keySec(k) < first)).get(day)!;
    // While its recordings are still there, one that came after the file was made counts as well.
    listed.set(day, Math.max(whole, v2Days.has(day) ? listed.get(day) ?? 0 : 0));
  }
  return new Map([...Object.entries(saved ?? {}), ...listed]);
}
