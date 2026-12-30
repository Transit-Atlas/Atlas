import { describe, expect, it } from 'vitest';
import { changedRecorderFiles, deployDecision, latestBuild, packMinutes, recordedSince, snapshotFolders, snapshotReads, waitOutPackMinutes, type RecorderDeployment } from '../live/recorder-daily-deploy';
import { PACK_FIRST_MINUTE } from '../../workers/gtfs-rt-archiver/src/v2';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { LIVE_SLOT_FILE_SPANS, slotFileKey } from '../../shared/liveSlotFiles';
import { liveSlotKey } from '../../shared/liveSlots';

const SHA = 'a6668d9a0'.padEnd(40, '0');

// CIV-3671: the daily run redeploys the Live recorder only by Live's rules.
describe('the recorder\'s changed-files gate', () => {
  it('skips when none of the files it bundles changed since its stamped build', () => {
    expect(deployDecision(SHA, [])).toMatchObject({ deploy: false });
  });
  it('deploys when any of them changed, and names them', () => {
    const d = deployDecision(SHA, ['shared/liveJoin.ts', 'workers/gtfs-rt-archiver/wrangler.recorder.toml']);
    expect(d.deploy).toBe(true);
    expect(d.reason).toContain('shared/liveJoin.ts');
  });
  it('deploys when its build is unstamped or unknown, since nothing can be compared', () => {
    expect(deployDecision(null, [])).toMatchObject({ deploy: true });
  });
});

// CIV-3778 (code scanning alert 60): git lists every changed name; the recorder's files are picked out here.
describe('the recorder\'s changed files', () => {
  const files = ['shared/liveJoin.ts', 'workers/gtfs-rt-archiver/src/index.ts', 'workers/gtfs-rt-archiver/wrangler.recorder.toml'];
  it('keeps only the files the recorder bundles, once each, sorted', () => {
    const diff = 'src/App.tsx\nworkers/gtfs-rt-archiver/src/index.ts\nshared/liveJoin.ts\nshared/liveJoin.ts\n';
    expect(changedRecorderFiles(diff, files)).toEqual(['shared/liveJoin.ts', 'workers/gtfs-rt-archiver/src/index.ts']);
  });
  it('finds none in an empty diff or one outside the recorder', () => {
    expect(changedRecorderFiles('', files)).toEqual([]);
    expect(changedRecorderFiles('docs/README.md\n', files)).toEqual([]);
  });
});

describe('the deployed build', () => {
  const dep = (id: string, created: string, message?: string): RecorderDeployment =>
    ({ id, created_on: created, annotations: message ? { 'workers/message': message } : {}, versions: [{ version_id: `v-${id}` }] });
  it('reads the latest deployment\'s "build <sha>" stamp and its own version, the one running', () => {
    const list = [dep('new', '2026-12-01T15:18:00Z', `build ${SHA}`), dep('old', '2026-11-29T02:23:54Z')];
    expect(latestBuild(list)).toEqual({ sha: SHA, createdOn: '2026-12-01T15:18:00Z', runningVersion: 'v-new' });
  });
  // CIV-3832: 2026-12-02's list. The 17:14 deploy rolled back to a3063062 (the 10:17 build), skipping the 10:22 version
  // that was running; a rollback must go to the version running when the deploy started.
  it('rolls back to the version running before the deploy, not the one before that', () => {
    const list = [dep('c622f59e', '2026-12-01T15:18:10Z', `build ${SHA}`), dep('a3063062', '2026-12-02T10:17:54Z', `build ${SHA}`), dep('3d3b2e0a', '2026-12-02T10:22:03Z', 'CIV-3671: no snapshot after the daily deploy')];
    expect(latestBuild(list).runningVersion).toBe('v-3d3b2e0a');
  });
  it('has no stamp for a hand deploy without one', () => {
    expect(latestBuild([dep('old', '2026-11-29T02:23:54Z')]).sha).toBeNull();
  });
});

describe('the pack minutes', () => {
  it('open two minutes before PACK_FIRST_MINUTE and allow a minute an agency, then the day\'s list (shared values, not typed here)', () => {
    expect(packMinutes()).toEqual({ first: PACK_FIRST_MINUTE - 2, last: PACK_FIRST_MINUTE + RECORDER_SLUGS.length });
  });
  it('waits out the window and no longer', () => {
    const w = { first: 3, last: 13 };
    expect(waitOutPackMinutes(Date.parse('2026-12-01T10:05:30Z'), w)).toBe(8.5 * 60_000);
    expect(waitOutPackMinutes(Date.parse('2026-12-01T10:13:59Z'), w)).toBe(1_000);
    expect(waitOutPackMinutes(Date.parse('2026-12-01T10:14:00Z'), w)).toBe(0);
    expect(waitOutPackMinutes(Date.parse('2026-12-01T10:02:59Z'), w)).toBe(0);
  });
});

describe('the snapshot check', () => {
  const at = Date.parse('2026-12-01T15:18:00Z');
  it('passes once any agency\'s snapshot is newer than the deploy', () => {
    expect(recordedSince([null, '2026-12-01T15:17:30Z', '2026-12-01T15:19:02Z'], at)).toBe(true);
  });
  it('fails while every snapshot predates it', () => {
    expect(recordedSince([null, '2026-12-01T15:17:30Z'], at)).toBe(false);
  });
});

// CIV-7607: after the switch an agency's own folder gets only late files, so the check would have rolled back every good build.
describe('where the check looks for a new build\'s snapshots', () => {
  const FROM = LIVE_SLOT_FILE_SPANS[0].from;
  it('is each agency\'s own folder before the switch, and the slot files\' alone after it', () => {
    expect(snapshotFolders(FROM - 1)).toEqual(RECORDER_SLUGS);
    expect(snapshotFolders(FROM)).toHaveLength(1);
  });
  it('is where the recorder writes at that moment', () => {
    expect(slotFileKey(FROM).startsWith(`live/${snapshotFolders(FROM)[0]}/`)).toBe(true);
    for (const slug of snapshotFolders(FROM - 30)) expect(liveSlotKey(slug, FROM - 30).startsWith(`live/${slug}/`)).toBe(true);
  });
});

// CIV-3832: run 46929338687 read nothing (every read failed and was taken as "no snapshot") and rolled back a recording build.
describe('the snapshot reads', () => {
  const ok = (v: string | null): PromiseSettledResult<string | null> => ({ status: 'fulfilled', value: v });
  const bad = (m: string): PromiseSettledResult<string | null> => ({ status: 'rejected', reason: new Error(m) });
  it('keeps each read time and names each failed read with its reason', () => {
    expect(snapshotReads([ok('2026-12-02T17:15:00Z'), bad('HTTP 403 Authentication error'), ok(null)], ['ttc', 'mbta', 'yrt']))
      .toEqual({ newest: ['2026-12-02T17:15:00Z', null, null], errors: ['mbta: HTTP 403 Authentication error'] });
  });
  it('has no errors when every read worked', () => {
    expect(snapshotReads([ok(null), ok('2026-12-02T17:15:00Z')], ['ttc', 'mbta']).errors).toEqual([]);
  });
});
