import { expect, it } from 'vitest';
import { tripRecordFailure } from '../live/tripRecordFailure';

// CIV-7398: the public log said only "build FAILED (exit 1)", because the analysis before it ends well when it leaves routes out.
it('the public log says how many routes the analysis left out and why, with no route, day or agency', () => {
  const log = "Error: Measured on another day's timetable (CIV-7398): 2026-12-20 2 of 146 trips\nError: Measured on another day's timetable (CIV-7398): 2026-12-19 1 of 15 trips\nError: Cannot create a string longer than 0x1fffffe8 characters\n    at /data/ttc/stop_times.txt";
  const { count } = tripRecordFailure('ttc', 'build', null, 'no day built (300 304 830)', { routes: 3, log });
  expect(count).toBe("routes the analysis left out: 3; errors in its log: measured on another day's timetable 2, a file too big to read at once 1");
  expect(tripRecordFailure('ttc', 'build', null, 'x', { routes: 1, log: 'TypeError: x at route 300' }).count).toBe('routes the analysis left out: 1; errors in its log: none it knows');
  expect(tripRecordFailure('ttc', 'build', null, 'x', { routes: 0, log }).count).toBeNull();
  expect(tripRecordFailure('ttc', 'upload', null, 'x', { routes: 3, log }).count).toBeNull();
});
