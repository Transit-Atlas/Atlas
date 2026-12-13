/**
 * CIV-5068 (Atlas#2355): which History v1 saves the CIV-4851 grade re-read left holding the map's grade, so build-history
 * stops calling them read the older way (olderReading). A save counts when its own body carries the re-read's mark
 * (GRADE_REREAD_FIELD, stamped by rereadBody from now on), or when config/history-grade-reread.json lists it (the saves the
 * re-read wrote or confirmed before the mark existed, from its write runs' reports) and it still holds the values listed
 * there, so a save replaced since then (a refresh, a restored backup) is never taken for re-read. Read-only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GRADE_REREAD_FIELD, REREAD_TICKET } from './historyV1Reread.js';

export type RereadList = Record<string, Record<string, number | null> | null>;

/** The checked-in list of saves the re-read wrote or confirmed before the mark, keyed by archive key. */
export function loadGradeRereadList(path = resolve('config/history-grade-reread.json')): RereadList {
  return (JSON.parse(readFileSync(path, 'utf8')) as { saves: RereadList }).saves;
}

/** Same period values, a missing period read as none. */
function samePeriods(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
}

/** Whether the save at `key` (its parsed body `data`) holds the re-read's map grade. */
export function isGradeReread(key: string, data: Record<string, unknown>, list: RereadList): boolean {
  if (data[GRADE_REREAD_FIELD] === REREAD_TICKET) return true;
  if (!(key in list)) return false;
  return samePeriods(list[key], data.headwayByPeriod as Record<string, unknown> | null | undefined);
}
