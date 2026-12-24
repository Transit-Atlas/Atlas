/**
 * CIV-6291: a timetable's stop_times.txt cut into one file per route, beside it. Live's analysis runs one route at a time, and
 * each run read the whole file and kept a few thousand of its lines: 3.2 million for the TTC, over 220 routes, every day.
 * Cut once when the timetable is unpacked (live-gtfs-for-window.ts); the analysis reads its own route's file where there is one.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCsv } from './live-agency-summary.js';

const SUFFIX = '-stop_times.txt';
const LINE_END = Buffer.from('\n');
const NEWLINE = LINE_END[0];

/** The stop_times file to read for one route: its own when the timetable was cut, else the whole one. */
export function stopTimesFileFor(dir: string, route: string): string {
  const own = join(dir, `${route}${SUFFIX}`);
  return existsSync(own) ? own : join(dir, 'stop_times.txt');
}

/**
 * Writes `<route_id>-stop_times.txt` for every route in trips.txt: the header and that route's lines, unchanged and in the
 * file's order, so a reader that keeps one route's trips gets the same rows from either file. Returns how many it wrote. A
 * timetable this can't cut safely keeps only its whole file: a quoted field that runs over a line end (a line is then not a
 * row), one before the trip id, or no trip_id column.
 * A route whose id can't name a file, or differs from another's only by case, is left to the whole file too.
 *
 * CIV-6738: the file is worked on as bytes, never as one string: the TTC's timetable of 2026-12-20 is 545 MB and JavaScript
 * holds no string over 512 MB, so every Live report run failed here.
 */
export function cutStopTimesByRoute(dir: string): number {
  for (const f of readdirSync(dir)) if (f.endsWith(SUFFIX)) rmSync(join(dir, f));
  const file = readFileSync(join(dir, 'stop_times.txt'));
  const headEnd = file.indexOf(NEWLINE);
  if (headEnd < 0) return 0;
  const column = file.toString('utf8', 0, headEnd).replace(/^﻿/, '').split(',').findIndex(h => h.trim().replace(/^"|"$/g, '') === 'trip_id');
  if (column < 0) return 0;
  const routesOf = new Map<string, string[]>();
  const spellings = new Map<string, Set<string>>();
  for (const t of readCsv(readFileSync(join(dir, 'trips.txt'), 'utf8'))) {
    const key = t.route_id.toLowerCase();
    spellings.set(key, (spellings.get(key) ?? new Set()).add(t.route_id));
    const routes = routesOf.get(t.trip_id);
    if (!routes) routesOf.set(t.trip_id, [t.route_id]);
    else if (!routes.includes(t.route_id)) routes.push(t.route_id);
  }
  const lines = new Map<string, Buffer[]>();
  for (const [, ids] of spellings) if (ids.size === 1) { const [id] = ids; if (/^[A-Za-z0-9_-]+$/.test(id)) lines.set(id, []); }
  for (let at = headEnd + 1; at < file.length;) {
    const next = file.indexOf(NEWLINE, at);
    const end = next < 0 ? file.length : next;
    const bytes = file.subarray(at, end);
    const line = bytes.toString('utf8');
    at = end + 1;
    let from = 0;
    for (let i = 0; i < column && from >= 0; i++) from = line.indexOf(',', from) + 1 || -1;
    const quote = line.indexOf('"');
    if (quote >= 0 && (quote < from || line.split('"').length % 2 === 0)) return 0;
    if (from < 0) continue;
    const id = line[from] === '"' ? line.slice(from + 1, line.indexOf('"', from + 1)) : line.slice(from).split(',', 1)[0];
    for (const route of routesOf.get(id.trim()) ?? []) lines.get(route)?.push(bytes, LINE_END);
  }
  const head = file.subarray(0, headEnd + 1);
  for (const [route, own] of lines) writeFileSync(join(dir, `${route}${SUFFIX}`), Buffer.concat([head, ...own]));
  return lines.size;
}
