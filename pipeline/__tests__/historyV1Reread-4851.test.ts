import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyReread, diffPeriods, parseV1Key, planReread, refreshRunAnchor, REREAD_BACKUP_PREFIX, RIDER_WEEK_REFRESH_FROM, type ArchiveStore, type PlanDeps, type RebuiltFeature } from '../historyV1Reread';

// CIV-4851 (#1515): the dry-run planner for re-reading older v1 History saves by the map's reader, and its guarded writer.
const row = (route: string, directionId: number, own: number, grade: number): RebuiltFeature => ({
  properties: {
    routeShortName: route, day: 'Weekday', directionId, routeRunsByPeriod: { evening: true },
    headwayByPeriod: { evening: own }, routeFilterHeadwayByPeriod: { evening: grade },
  },
});
const saved = (evening: number | null) => JSON.stringify({ headway: 12, prevHeadway: null, tier: 'T', routeLongName: 'Long', headwayByPeriod: evening == null ? null : { evening }, noTripPeriods: null, geometry: null, processedAt: 'x' });
const sidecar = (refDate: string, routes: string[]) => JSON.stringify({ slug: 's', periodKey: 'p', refDate, routes: Object.fromEntries(routes.map(r => [r, {}])) });

function fixture() {
  const objects = new Map<string, string>([
    ['history/s/1/20260101.json', saved(20)],       // direction 0's own value 20, the map grades 37
    ['history/s/1/20250101.json', saved(20)],       // no archived zip
    ['history/s/1/20240101.json', saved(20)],       // sidecar names routes the rebuild lacks
    ['history/s/1/20230101.json', saved(37)],       // already the grade
    ['history/s/latest.json', '{}'],
    ['history-v2/s/20260101.json', sidecar('2026-01-05', ['1'])],
    ['history-v2/s/20240101.json', sidecar('2024-01-05', ['1', 'gone'])],
    ['history-v2/s/20230101.json', sidecar('2023-01-05', ['1'])],
  ]);
  const zips = ['gtfs/archive/s/20260101.zip', 'gtfs/archive/s/20240101.zip', 'gtfs/archive/s/20230101.zip'];
  const feats = [row('1', 0, 20, 37), row('1', 1, 22, 37)];
  const deps: PlanDeps = {
    list: async p => [...objects.keys(), ...zips].filter(k => k.startsWith(p)),
    get: async k => objects.get(k) ?? null,
    getBuffer: async k => (zips.includes(k) ? Buffer.from(k) : null),
    liveFeatures: async () => null,
    rebuild: async (_buf, pin) => ({ features: pin.refDate === '2023-01-05' ? [row('1', 0, 37, 37)] : feats, referenceDate: pin.refDate }),
    feedHash: () => 'h',
    feedDates: async () => ({ feedStart: '20200101', feedExpiry: '20300101' }),
  };
  return { deps, objects };
}

describe('planReread (#1515)', () => {
  it('re-reads a period whose direction-0 value differs from the grade, and skips and reports the rest', async () => {
    const { deps } = fixture();
    const plan = await planReread(deps, 's');
    const by = Object.fromEntries(plan.files.map(f => [f.periodKey, f]));
    expect(by['20260101'].status).toBe('changed');
    expect(by['20260101'].old?.headwayByPeriod).toEqual({ evening: 20 });
    expect(by['20260101'].new?.headwayByPeriod).toEqual({ evening: 37 });
    expect(by['20260101'].changes).toEqual([{ period: 'evening', old: 20, new: 37, kind: 'longer' }]);
    expect(by['20250101']).toMatchObject({ status: 'skipped', reason: 'no archived zip for the period' });
    expect(by['20240101']).toMatchObject({ status: 'skipped', reason: 'route keys differ from the published sidecar' });
    // CIV-5068: a save already at the grade is written once, only to add the re-read mark.
    expect(by['20230101'].status).toBe('marked');
    expect(plan.totals).toMatchObject({ filesRead: 4, reReadable: 2, filesChanged: 2, filesMarked: 1, routePeriods: { longer: 1, shorter: 0, figureToNone: 0, noneToFigure: 0 } });
    expect(plan.totals.skipped).toEqual({ 'no archived zip for the period': 1, 'route keys differ from the published sidecar': 1 });
  });

  it('keeps every other saved field and plans the backup under history-v1-replaced/CIV-4851', async () => {
    const { deps } = fixture();
    const plan = await planReread(deps, 's', { period: '20260101' });
    expect(JSON.parse(plan.changes[0].newBody)).toMatchObject({ headway: 12, tier: 'T', routeLongName: 'Long', processedAt: 'x', headwayByPeriod: { evening: 37 } });
    expect(plan.backupPlan).toEqual([{ from: 'history/s/1/20260101.json', to: 'history-v1-replaced/CIV-4851/history/s/1/20260101.json' }]);
  });

  it('skips a file whose route is not in the rebuild, and reads the live release for the current period', async () => {
    const { deps, objects } = fixture();
    objects.set('history/s/9/20260101.json', saved(20));
    objects.set('history/s/1/20261231.json', saved(20));
    deps.liveFeatures = async () => [row('1', 0, 20, 30)];
    const plan = await planReread(deps, 's', { currentPeriodKey: '20261231' });
    const by = Object.fromEntries(plan.files.map(f => [f.key, f]));
    expect(by['history/s/9/20260101.json']).toMatchObject({ status: 'skipped', reason: 'route key not in the rebuild' });
    expect(by['history/s/1/20261231.json'].new?.headwayByPeriod).toEqual({ evening: 30 });
  });

  // CIV-5060 (#2352): Brampton 1's Dec 2026 save had no v2 sidecar, so it kept its older reading (every 20, not 37).
  it('re-reads a save with no sidecar at its own refresh run’s week, and leaves saves from before the rider week as they are', async () => {
    const { deps, objects } = fixture();
    const withRun = (evening: number, processedAt: string) => JSON.stringify({ ...JSON.parse(saved(evening)), processedAt });
    objects.set('history/s/1/20261220.json', withRun(20, '2026-12-06T12:00:00Z'));
    objects.set('history/s/2/20261220.json', withRun(20, '2026-10-20T12:00:00Z'));
    const anchors: string[] = [];
    deps.list = async p => [...objects.keys(), 'gtfs/archive/s/20261220.zip'].filter(k => k.startsWith(p));
    deps.getBuffer = async k => Buffer.from(k);
    deps.rebuild = async (_b, pin) => { anchors.push(pin.overrides.serviceAnchor ?? ''); return { features: [row('1', 0, 20, 37), row('2', 0, 20, 37)], referenceDate: pin.refDate }; };
    const plan = await planReread(deps, 's', { period: '20261220' });
    const by = Object.fromEntries(plan.files.map(f => [f.key, f]));
    expect(by['history/s/1/20261220.json'].new?.headwayByPeriod).toEqual({ evening: 37 });
    expect(by['history/s/2/20261220.json']).toMatchObject({ status: 'skipped', reason: 'no v2 sidecar to pin the read date' });
    expect(anchors).toEqual(['20261207']);
  });

  it('knows a refresh run’s anchor only from the rider-week refreshes on', () => {
    expect(refreshRunAnchor('2026-12-06T12:00:00Z')).toBe('20261207');
    expect(refreshRunAnchor('2026-11-02T14:50:17Z')).toBe('20261103');
    expect(refreshRunAnchor('2026-10-27T12:00:00Z')).toBeNull();
    expect(refreshRunAnchor(undefined)).toBeNull();
    expect(RIDER_WEEK_REFRESH_FROM).toBe('20261029');
  });

  it('counts the other change kinds and parses keys', () => {
    expect(diffPeriods({ a: 10, b: 10, c: 10, d: null }, { a: 5, b: null, c: 12, d: 9 }).map(c => c.kind)).toEqual(['shorter', 'figureToNone', 'longer', 'noneToFigure']);
    expect(parseV1Key('s', 'history/s/R/5/20260101.json')).toEqual({ routeKey: 'R/5', periodKey: '20260101' });
    expect(parseV1Key('s', 'history/s/latest.json')).toBeNull();
  });
});

describe('applyReread (fake store, never R2)', () => {
  const changes = [1, 2, 3].map(i => ({ key: `history/s/${i}/p.json`, oldBody: `old${i}`, newBody: `new${i}` }));
  const env = { ATLAS_HISTORY_V2: '1' };
  function store(failOn?: (op: string, key: string) => boolean) {
    const m = new Map(changes.map(c => [c.key, c.oldBody]));
    const ops: string[] = [];
    const s: ArchiveStore = {
      get: async k => m.get(k) ?? null,
      put: async (k, b) => { if (failOn?.('put', k)) throw new Error('boom'); ops.push(`put ${k}`); m.set(k, b); },
    };
    return { s, m, ops };
  }

  it('backs up every changed file before overwriting any', async () => {
    const { s, m, ops } = store();
    await expect(applyReread(s, changes, 'CIV-4851', env)).resolves.toEqual({ backedUp: 3, written: 3 });
    expect(ops.slice(0, 3).every(o => o.startsWith(`put ${REREAD_BACKUP_PREFIX}`))).toBe(true);
    expect(ops.slice(3)).toEqual(changes.map(c => `put ${c.key}`));
    expect(m.get(`${REREAD_BACKUP_PREFIX}history/s/2/p.json`)).toBe('old2');
    expect(m.get('history/s/2/p.json')).toBe('new2');
  });

  it('a failed backup stops before anything is overwritten', async () => {
    const { s, m } = store((_o, k) => k === `${REREAD_BACKUP_PREFIX}history/s/2/p.json`);
    await expect(applyReread(s, changes, 'CIV-4851', env)).rejects.toThrow('boom');
    expect(changes.every(c => m.get(c.key) === c.oldBody)).toBe(true);
  });

  it('a failed overwrite stops at the first failure', async () => {
    const { s, m } = store((_o, k) => k === 'history/s/2/p.json');
    await expect(applyReread(s, changes, 'CIV-4851', env)).rejects.toThrow('boom');
    expect(m.get('history/s/1/p.json')).toBe('new1');
    expect(m.get('history/s/2/p.json')).toBe('old2');
    expect(m.get('history/s/3/p.json')).toBe('old3');
  });

  it('refuses a wrong ticket, a missing flag, and a file changed since planning', async () => {
    const a = store();
    await expect(applyReread(a.s, changes, 'CIV-1', env)).rejects.toThrow('ticket');
    await expect(applyReread(a.s, changes, 'CIV-4851', {})).rejects.toThrow('ATLAS_HISTORY_V2');
    expect(a.ops).toEqual([]);
    const b = store();
    b.m.set('history/s/2/p.json', 'someone else');
    await expect(applyReread(b.s, changes, 'CIV-4851', env)).rejects.toThrow('changed since');
    expect(b.m.get('history/s/3/p.json')).toBe('old3');
  });
});

describe('the re-read calls the map\'s reader and reads no grade of its own', () => {
  it('imports routeGradeByPeriod and never touches the stored filter fields', () => {
    for (const f of ['../historyV1Reread.ts', '../history-v1-grade-reread.ts']) {
      const code = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/routeFilterHeadwayByPeriod|worstDirectionHeadwayByPeriod|tileEffectiveHeadwayExpr|\brv_/);
    }
    expect(readFileSync(new URL('../historyV1Reread.ts', import.meta.url), 'utf8')).toMatch(/import \{ routeGradeByPeriod \} from '\.\.\/shared\/routeGradeByPeriod\.js'/);
  });
});
