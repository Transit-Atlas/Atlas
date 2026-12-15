/**
 * CIV-5850: live-trip-times read stop_times.txt one line at a time, so a quoted newline cut a field in two (and a
 * quoted comma or doubled quote before trip_id could shift the row). It streams through the shared parser now.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTimes } from '../live/live-trip-times';

describe('live-trip-times stop_times reader (CIV-5850)', () => {
  it('reads quoted commas, doubled quotes and a quoted newline as the CSV says', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'trip-times-'));
    writeFileSync(join(dir, 'stop_times.txt'), 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"t,1",01:00:00,01:00:00,"s""x",1\n"t,1",01:05:00,01:05:00,s2,2\n"multi\nline",02:00:00,02:00:00,s3,1\n');
    const times = await readTimes(dir);
    expect(times.get('t,1')).toEqual([
      { stopId: 's"x', dep: 3600, tp: 0, seq: 1 },
      { stopId: 's2', dep: 3900, tp: 0, seq: 2 },
    ]);
    expect(times.get('multi\nline')).toEqual([{ stopId: 's3', dep: 7200, tp: 0, seq: 1 }]);
    expect(await readTimes(join(dir, 'missing'))).toEqual(new Map());
  });
});
