import { describe, expect, it } from 'vitest';
import { assertDeletableRunKeys, DELETE_OLD_RUNS_AFTER_RELEASE, FAILED_RUN_KEEP_MS, MAX_RUNS_PER_PRUNE, planRunsPrune, RUN_SOURCE_WINDOW_MS, runIdOfKey, type RunOutcome } from '../runsPrune';
import { RELEASE_HISTORY_KEY } from '../../shared/releaseHistory';
import { pruneOldRuns, type RunsPruneIo } from '../pruneRuns';

const H = 60 * 60 * 1000;
const runs = [
  { id: '100', newest: 10 * H, outcome: 'success' as const },
  { id: '200', newest: 50 * H, outcome: 'success' as const },
  { id: '300', newest: 90 * H, outcome: 'success' as const }, // built the live release
  { id: '400', newest: 95 * H, outcome: 'success' as const }, // after live: unpublished
];

describe('planRunsPrune (CIV-2995)', () => {
  it('keeps the runs kept releases came from, runs after the live release, and the newest run', () => {
    const plan = planRunsPrune({
      now: 100 * H,
      runs,
      kept: [
        { releaseId: 'release-a', generatedAt: 51 * H }, // inferred: run 200 an hour before
        { releaseId: 'release-live', generatedAt: 92 * H, sourcePrefix: 'atlas/runs/300', live: true },
      ],
    });
    expect(plan.keep.map(k => k.id)).toEqual(['200', '300', '400']);
    expect(plan.delete).toEqual(['100']);
    expect(plan.keep.find(k => k.id === '300')!.why).toContain('release-live was built from it');
    expect(plan.keep.find(k => k.id === '400')!.why).toContain('written after the live release');
  });

  it('does not tie a release to a run written longer than the window before it', () => {
    const plan = planRunsPrune({ now: 100 * H, runs: [{ id: '1', newest: 0, outcome: 'success' as const }, { id: '2', newest: 1, outcome: 'success' as const }], kept: [{ releaseId: 'r', generatedAt: 1 + RUN_SOURCE_WINDOW_MS + 1, live: true }] });
    expect(plan.delete).toEqual(['1']); // run 2 is kept only as the newest run
  });

  it('refuses to plan without a live release', () => {
    expect(() => planRunsPrune({ now: 100 * H, runs, kept: [{ releaseId: 'r', generatedAt: 0 }] })).toThrow(/No live release/);
  });

  it('only ever deletes keys inside a run folder it plans to delete', () => {
    const plan = { keep: [{ id: '2', why: '' }], delete: ['1'] };
    expect(() => assertDeletableRunKeys(['atlas/runs/1/ttc.json'], plan)).not.toThrow();
    expect(() => assertDeletableRunKeys(['atlas/runs/2/ttc.json'], plan)).toThrow(/Refusing/);
    expect(() => assertDeletableRunKeys(['atlas/ttc.json'], plan)).toThrow(/Refusing/);
    expect(runIdOfKey('atlas/runs/123/')).toBeNull();
  });
});

describe('the clean-up after each release (CIV-6066)', () => {
  const DAY = 24 * H;
  const now = 100 * DAY;
  const releases = [['release-a', 97], ['release-b', 98], ['release-live', 99]] as const;
  /** Runs 1..n, a day apart up to day 95, plus run 900, which built the live release. */
  const bucket = (n: number, outcomes: Record<string, RunOutcome> = {}, sources: Record<string, string> = {}) => {
    const deleted: string[] = [];
    const text: Record<string, string> = {
      'atlas/release.json': JSON.stringify({ releaseId: 'release-live' }),
      [RELEASE_HISTORY_KEY]: JSON.stringify(releases.map(([releaseId, d]) => ({ releaseId, generatedAt: new Date(d * DAY).toISOString() }))),
    };
    for (const [id, d] of releases) text[`atlas/releases/${id}/manifest.json`] = JSON.stringify({ generatedAt: new Date(d * DAY).toISOString(), sourcePrefix: id === 'release-live' ? 'atlas/runs/900' : sources[id] });
    const io: RunsPruneIo = {
      getText: async key => text[key] ?? null,
      listObjects: async () => [...Array.from({ length: n }, (_, i) => ({ key: `atlas/runs/${i + 1}/ttc.json`, size: 10, lastModified: new Date((95 - n + i + 1) * DAY) })), { key: 'atlas/runs/900/ttc.json', size: 10, lastModified: new Date(98.9 * DAY) }],
      deleteKeys: async keys => { deleted.push(...keys); return keys.length; },
      outcomeOf: async id => outcomes[id] ?? 'success',
    };
    return { io, deleted };
  };

  it('is switched on: a release deletes the folders it lists, and a dry run deletes none', async () => {
    expect(DELETE_OLD_RUNS_AFTER_RELEASE).toBe(true);
    const listed = bucket(3);
    const { plan } = await pruneOldRuns({ dryRun: true, now }, listed.io);
    expect(plan.delete).toEqual(['1', '2', '3']);
    expect(listed.deleted).toEqual([]);
    const b = bucket(3);
    await pruneOldRuns({ dryRun: !DELETE_OLD_RUNS_AFTER_RELEASE, now }, b.io);
    expect(b.deleted).toEqual(['atlas/runs/1/ttc.json', 'atlas/runs/2/ttc.json', 'atlas/runs/3/ttc.json']);
  });

  it("never deletes the live release's folder or a rollback release's", async () => {
    const b = bucket(3, {}, { 'release-a': 'atlas/runs/1', 'release-b': 'atlas/runs/3' });
    await pruneOldRuns({ dryRun: false, now }, b.io);
    expect(b.deleted).toEqual(['atlas/runs/2/ttc.json']);
  });

  it('keeps a failed run for 14 days, and a run that is still going or whose ending is unknown', async () => {
    const at = (age: number, outcome: RunOutcome) => planRunsPrune({ now, kept: [{ releaseId: 'release-live', generatedAt: now, sourcePrefix: 'atlas/runs/900', live: true }], runs: [{ id: '1', newest: now - age, outcome }, { id: '900', newest: now - 1, outcome: 'success' }] }).delete;
    expect(at(FAILED_RUN_KEEP_MS - 1, 'failed')).toEqual([]);
    expect(at(FAILED_RUN_KEEP_MS, 'failed')).toEqual(['1']);
    expect(at(FAILED_RUN_KEEP_MS * 3, 'running')).toEqual([]);
    expect(at(FAILED_RUN_KEEP_MS * 3, 'unknown')).toEqual([]);
  });

  it('deletes nothing when the list is over the limit, unless the limit is raised by hand', async () => {
    const b = bucket(MAX_RUNS_PER_PRUNE + 1);
    await expect(pruneOldRuns({ dryRun: false, now }, b.io)).rejects.toThrow(/over the limit of 5; nothing deleted/);
    expect(b.deleted).toEqual([]);
    await pruneOldRuns({ dryRun: false, now, maxRuns: MAX_RUNS_PER_PRUNE + 1 }, b.io);
    expect(b.deleted).toHaveLength(MAX_RUNS_PER_PRUNE + 1);
  });
});
