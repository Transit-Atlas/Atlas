/**
 * CIV-7824: the record of a finished UTC day whose Live recordings were each made into one file per agency (scripts/live/live-day-files.ts):
 * what each checked file holds. CIV-7845: also which minutes were recorded, so the count of recorded days needs no recording of its own.
 */
export interface DayFileEntry {
  bytes: number; md5: string; snapshots: number;
  /** Distinct clock minutes with a recording, as snapshotsPerDay counts them, and the day's first recording (seconds). Not there when the recordings themselves were already gone. */
  minutes?: number; first?: number;
  /** Hours (their start) whose pack was damaged, made from the recordings still there: look before deleting those. */
  damagedPacks?: number[];
}
/** What a day's record holds for each agency whose file was checked; a day is done when none is `failed`. */
export interface DayRecord {
  files: Record<string, DayFileEntry>;
  failed: number;
  /** Agencies with recordings that day and no pack, so no file. */ noFile: string[];
}

/** A folder of its own, under no delete rule (LIVE_RAW_PREFIXES). A day with a failure is kept under another name, so the listing alone says which days are done. */
export const DAY_RECORD_PREFIX = 'day-files-checked/';
export const dayRecordKey = (day: string, done: boolean): string => `${DAY_RECORD_PREFIX}${day}${done ? '' : '.unfinished'}.json`;
/** The day a finished day's record is for; null for anything else in the folder. */
export const recordedDay = (key: string): string | null => /^day-files-checked\/(\d{4}-\d{2}-\d{2})\.json$/.exec(key)?.[1] ?? null;
