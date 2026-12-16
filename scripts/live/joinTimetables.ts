/**
 * CIV-6311 (Atlas-Internal#1911): an agency whose service is in two timetables (GRT: its buses, and ION light rail in a feed of
 * its own) read as one by Live's analysis. The map's pipeline reads both (supplementalFeedUrls), and Live recorded both, but Live
 * analysed against the main one alone: every ION trip matched nothing, so GRT's days fell under the match share and never built.
 *
 * The second timetable's rows are added to the main one's unpacked files. The pipeline refuses route, trip and shape ids that two
 * feeds share (processAgencyFeeds), so those stay as they are and a live trip still finds its own; service ids are only each
 * feed's own calendar, so the second's get a prefix. A stop both list is one stop: the main timetable's row stands. The second
 * calendar is cut to the dates the main one covers, as the analysis picks each day's timetable by them (feedForDate).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCsv } from './live-agency-summary.js';

const FILES = ['routes.txt', 'trips.txt', 'stops.txt', 'shapes.txt', 'calendar.txt', 'calendar_dates.txt', 'stop_times.txt'] as const;
const csvField = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const columnsOf = (text: string) => text.slice(0, text.search(/\r?\n|$/)).replace(/^﻿/, '').split(',').map(h => h.trim().replace(/^"|"$/g, ''));
const idsIn = (dir: string, file: string, column: string) => new Set(existsSync(join(dir, file)) ? readCsv(readFileSync(join(dir, file), 'utf8')).map(r => r[column]).filter(Boolean) : []);

/** A calendar row kept to start..end (YYYYMMDD), or null when none of it is inside. */
function inside(file: string, r: Record<string, string>, { start, end }: { start: string; end: string }): Record<string, string> | null {
  if (file === 'calendar_dates.txt') return r.date >= start && r.date <= end ? r : null;
  if (file !== 'calendar.txt') return r;
  const from = r.start_date > start ? r.start_date : start, to = r.end_date < end ? r.end_date : end;
  return from <= to ? { ...r, start_date: from, end_date: to } : null;
}

/** Adds the timetable unpacked in `second` to the one in `main`, which covers `dates`. `prefix` marks the second's service ids. Throws on a shared route, trip or shape id. */
export function joinTimetable(main: string, second: string, prefix: string, dates: { start: string; end: string }): void {
  for (const [file, column] of [['routes.txt', 'route_id'], ['trips.txt', 'trip_id'], ['trips.txt', 'shape_id']] as const) {
    const had = idsIn(main, file, column);
    const shared = [...idsIn(second, file, column)].filter(id => had.has(id));
    if (shared.length) throw new Error(`the two timetables share ${shared.length} ${column}s (e.g. ${shared.slice(0, 3).join(', ')})`);
  }
  const mainStops = idsIn(main, 'stops.txt', 'stop_id');
  for (const file of FILES) {
    if (!existsSync(join(second, file))) continue;
    const added = readFileSync(join(second, file), 'utf8');
    const path = join(main, file);
    const text = existsSync(path) ? readFileSync(path, 'utf8') : `${columnsOf(added).join(',')}\n`;
    // Columns only the second has go at the end, so nothing it says is lost; the main rows read as blank there.
    const had = columnsOf(text), extra = columnsOf(added).filter(c => !had.includes(c)), columns = [...had, ...extra];
    const rows = readCsv(added)
      .map(r => inside(file, r, dates))
      .filter((r): r is Record<string, string> => r !== null)
      .filter(r => file !== 'stops.txt' || !mainStops.has(r.stop_id))
      .map(r => columns.map(c => csvField(c === 'service_id' && r[c] ? `${prefix}${r[c]}` : r[c] ?? '')).join(','));
    // The file keeps its own line ends: a reader settles on the first kind it meets, and runs rows ending the other way together.
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const body = text.slice(text.search(/\r?\n|$/)).replace(/(\r?\n)*$/, '');
    writeFileSync(path, `${[columns.map(csvField).join(',') + body, ...rows].join(eol)}${eol}`);
  }
}
