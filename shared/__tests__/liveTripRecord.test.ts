import { describe, expect, it } from 'vitest';
import { backfillWindows, buildTripRecords, completeDates, tripRecordKey, windowsLeft, writeTripRecords, type ObsFile, type TripRecordSink } from '../liveTripRecord';

const run = (date: string, tripId: string, vehicleId: string | undefined, t0: number) => ({
  date, directionId: 0, tripId, vehicleId,
  stops: [{ stopId: 'A', t: t0, delaySec: 30 }, { stopId: 'B', t: t0 + 120.4, delaySec: -61.2 }],
});
const obs = (route: string, runs: ObsFile['runs'], unmatched: ObsFile['unmatched'] = []): ObsFile => ({ schema: 2, agency: 'ttc', route, runs, unmatched });

describe('completeDates (CIV-5823)', () => {
  const files = [obs('1', [run('2026-12-01', 't1', 'v1', 1), run('2026-12-02', 't2', 'v1', 2)]), obs('2', [run('2026-12-03', 't3', 'v2', 3)])];
  it('drops the newest date, which may still be filling', () => {
    expect(completeDates(files)).toEqual(['2026-12-01', '2026-12-02']);
  });
  it('counts a date only an unmatched run reached', () => {
    expect(completeDates([...files, obs('3', [], [{ date: '2026-12-04', tripId: 'x', vehicleId: 'v', firstT: 1, lastT: 2 }])])).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
  it('takes every date up to --through when given', () => {
    expect(completeDates(files, '2026-12-03')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(completeDates(files, '2026-12-01')).toEqual(['2026-12-01']);
  });
  it('leaves out a stray trip dated before the first day read, which would save that day almost empty for good', () => {
    expect(completeDates(files, undefined, '2026-12-02')).toEqual(['2026-12-02']);
    expect(completeDates(files, '2026-12-03', '2026-12-02')).toEqual(['2026-12-02', '2026-12-03']);
  });
  it('has none when nothing was read', () => { expect(completeDates([])).toEqual([]); });
});

describe('buildTripRecords (CIV-5823)', () => {
  it('groups every route by service date, with vehicle and rounded stop times, in a fixed order', () => {
    const a = obs('2', [run('2026-12-01', 'tB', 'v9', 50)], [{ date: '2026-12-01', tripId: 'ghost', vehicleId: 'v3', firstT: 5, lastT: 9 }]);
    const b = obs('1', [run('2026-12-01', 'tA', undefined, 10), run('2026-12-02', 'tC', 'v1', 70)]);
    const forward = buildTripRecords([a, b], '2026-12-02'), backward = buildTripRecords([b, a], '2026-12-02');
    expect(JSON.stringify([...forward])).toBe(JSON.stringify([...backward]));
    const day = forward.get('2026-12-01')!;
    expect(day.trips.map(t => `${t.route}:${t.tripId}`)).toEqual(['1:tA', '2:tB']);
    expect(day.trips[0].vehicleId).toBeNull();
    expect(day.trips[1].stops).toEqual([['A', 50, 30], ['B', 170, -61]]);
    expect(day.unmatched).toEqual([{ route: '2', tripId: 'ghost', vehicleId: 'v3', firstT: 5, lastT: 9 }]);
    expect(forward.get('2026-12-02')!.trips).toHaveLength(1);
  });
  it('holds back the newest date by default', () => {
    expect([...buildTripRecords([obs('1', [run('2026-12-01', 't', 'v', 1), run('2026-12-02', 't', 'v', 2)])]).keys()]).toEqual(['2026-12-01']);
  });
});

function memorySink(initial: string[] = []): TripRecordSink & { store: Map<string, Uint8Array> } {
  const store = new Map<string, Uint8Array>(initial.map(k => [k, new Uint8Array([9])]));
  return {
    store,
    exists: async k => store.has(k),
    put: async (k, body) => { if (store.has(k)) throw new Error('would overwrite'); store.set(k, body); },
  };
}

describe('writeTripRecords never overwrites (CIV-5823)', () => {
  const files = new Map([['2026-12-01', new Uint8Array([1])], ['2026-12-02', new Uint8Array([2])]]);
  it('writes new dates under trips/<agency>/', async () => {
    const sink = memorySink();
    const r = await writeTripRecords(files, 'ttc', sink);
    expect(r.written).toEqual(['trips/ttc/2026-12-01.json.gz', 'trips/ttc/2026-12-02.json.gz']);
    expect(tripRecordKey('ttc', '2026-12-01')).toBe(r.written[0]);
  });
  it('skips a key that exists and leaves its content', async () => {
    const sink = memorySink(['trips/ttc/2026-12-01.json.gz']);
    const r = await writeTripRecords(files, 'ttc', sink);
    expect(r.skipped).toEqual(['trips/ttc/2026-12-01.json.gz']);
    expect(r.written).toEqual(['trips/ttc/2026-12-02.json.gz']);
    expect([...sink.store.get('trips/ttc/2026-12-01.json.gz')!]).toEqual([9]);
  });
  it('a second run writes nothing', async () => {
    const sink = memorySink();
    await writeTripRecords(files, 'ttc', sink);
    expect((await writeTripRecords(files, 'ttc', sink)).written).toEqual([]);
  });
});

describe('backfillWindows (CIV-5823)', () => {
  it('covers the kept days newest first, in chunks', () => {
    expect(backfillWindows('2026-12-19', 116, 56)).toEqual([{ through: '2026-12-19', days: 56 }, { through: '2026-10-24', days: 56 }, { through: '2026-08-29', days: 56 }]);
    expect(backfillWindows('2026-12-19', 0, 56)).toEqual([]);
  });
  it('goes on where a run that ran out of time stopped: a window with every day saved is not read again', async () => {
    const saved = new Set(['2026-12-19', '2026-12-18', '2026-12-17']);
    expect(await windowsLeft(backfillWindows('2026-12-19', 6, 2), async d => saved.has(d))).toEqual([{ through: '2026-12-17', days: 2 }, { through: '2026-12-15', days: 2 }]);
  });
});
