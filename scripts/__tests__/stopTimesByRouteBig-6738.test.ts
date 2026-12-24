// CIV-6738: the TTC's 2026-12-20 timetable has a 545 MB stop_times.txt. Node reads no file over 512 MB as text, so every Live report
// run failed when the timetable was cut by route. Here reading that file as text fails as it does at that size.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cutStopTimesByRoute } from '../live/stopTimesByRoute';

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  const readAsBytesOnly = (path: string, encoding?: unknown) => {
    if (encoding && path.endsWith('/stop_times.txt')) throw new Error('Cannot create a string longer than 0x1fffffe8 characters');
    return fs.readFileSync(path, encoding as 'utf8');
  };
  return { ...fs, default: { ...fs, readFileSync: readAsBytesOnly }, readFileSync: readAsBytesOnly };
});

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'stop-times-big-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

it('cuts a stop_times.txt too big to read as text, keeping each line as it was', () => {
  writeFileSync(join(dir, 'trips.txt'), 'route_id,trip_id\n7,b\n43,a\n');
  writeFileSync(join(dir, 'stop_times.txt'), 'trip_id,stop_id,stop_headsign\na,1,"43 GARE MONTRÉAL, EST"\nb,5,x\na,2,y');
  expect(cutStopTimesByRoute(dir)).toBe(2);
  expect(readFileSync(join(dir, '43-stop_times.txt'), 'utf8')).toBe('trip_id,stop_id,stop_headsign\na,1,"43 GARE MONTRÉAL, EST"\na,2,y\n');
  expect(readFileSync(join(dir, '7-stop_times.txt'), 'utf8')).toBe('trip_id,stop_id,stop_headsign\nb,5,x\n');
});
