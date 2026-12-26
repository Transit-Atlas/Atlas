import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accountFrom, compareCrons, expectedPrefixes, formatAge, parseWranglerToml, pausedPrefixes, slotFileNote, workersToCheck } from './audit-live-state';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { LIVE_SLOT_FILE_SPANS } from '../../shared/liveSlotFiles';

describe('parseWranglerToml', () => {
  it('reads name, bucket and crons, ignoring comments', () => {
    const cfg = parseWranglerToml([
      '# name = "commented-out"',
      'name = "atlas-gtfs-rt-archiver-x"',
      '[vars]',
      'name = "not-top-level"',
      '[[r2_buckets]]',
      'binding = "BUCKET"',
      'bucket_name = "atlas-live"',
      '[triggers]',
      'crons = ["* * * * *", "*/5 * * * *"] # every minute',
    ].join('\n'), 'wrangler.x.toml');
    expect(cfg).toEqual({ file: 'wrangler.x.toml', name: 'atlas-gtfs-rt-archiver-x', bucket: 'atlas-live', crons: ['* * * * *', '*/5 * * * *'], accountId: null });
  });

  it('reads a multi-line crons array, and none when there is no [triggers]', () => {
    expect(parseWranglerToml('name = "a"\n[triggers]\ncrons = [\n  "0 * * * *",\n]\n').crons).toEqual(['0 * * * *']);
    expect(parseWranglerToml('name = "a"\n[vars]\nX = "1"\n').crons).toEqual([]);
  });

  // CIV-1689: the repo config must match the live schedule. CIV-2217: only the cloud recorder runs every minute; the
  // per-shard v1 Workers have no cron.
  it('matches the archiver configs in the repo', () => {
    const read = (f: string) => parseWranglerToml(readFileSync(new URL(`../../workers/gtfs-rt-archiver/${f}`, import.meta.url), 'utf8'), f);
    expect(read('wrangler.recorder.toml')).toMatchObject({ name: 'atlas-live-recorder', bucket: 'atlas-live', crons: ['* * * * *'] });
    expect(read('wrangler.toml')).toMatchObject({ name: 'atlas-gtfs-rt-archiver-ttc-positions', crons: [] });
    for (const f of ['wrangler.hamilton.toml', 'wrangler.kingston.toml', 'wrangler.mbta.toml', 'wrangler.ttc-trips.toml', 'wrangler.stm.toml', 'wrangler.burlington-halifax.toml']) {
      expect(read(f).crons, f).toEqual([]);
    }
  });
});

describe('compareCrons', () => {
  const cfg = (name: string, crons: string[]) => ({ file: `${name}.toml`, name, bucket: 'atlas-live', crons, accountId: null });

  it('flags a live cron the toml lacks, and passes matching ones regardless of order or spacing', () => {
    const rows = compareCrons(
      { a: ['* * * * *'], b: [], c: ['*/5 * * * *', '*  * * * *'] },
      [cfg('a', []), cfg('b', []), cfg('c', ['* * * * *', '*/5 * * * *'])],
    );
    expect(rows.map(r => [r.worker, r.status])).toEqual([['a', 'mismatch'], ['b', 'ok'], ['c', 'ok']]);
  });

  it('flags a live Worker with no toml and a toml with no live Worker', () => {
    const rows = compareCrons({ orphan: [] }, [cfg('undeployed', ['* * * * *'])]);
    expect(rows.map(r => [r.worker, r.status])).toEqual([['orphan', 'no toml'], ['undeployed', 'not deployed']]);
  });
});

// #2064: the cloud recorder read as deployed, and the account read without CLOUDFLARE_ACCOUNT_ID by hand.
describe('the cloud recorder and its account (#2064)', () => {
  const read = (f: string) => parseWranglerToml(readFileSync(new URL(`../../workers/gtfs-rt-archiver/${f}`, import.meta.url), 'utf8'), f);
  it('reads atlas-live-recorder\'s cron, not only the atlas-gtfs-rt-archiver-* Workers', () => {
    const ids = ['atlas-live-recorder', 'atlas-gtfs-rt-archiver-mbta', 'atlas-studio-mcp'];
    expect(workersToCheck(ids, [read('wrangler.recorder.toml')])).toEqual(['atlas-live-recorder', 'atlas-gtfs-rt-archiver-mbta']);
  });
  it('takes the account from CLOUDFLARE_ACCOUNT_ID, else the one account_id the configs name', () => {
    const configs = [read('wrangler.recorder.toml'), read('wrangler.mbta.toml')];
    expect(read('wrangler.recorder.toml').accountId).toMatch(/^[0-9a-f]{32}$/);
    expect(accountFrom(undefined, configs)).toBe(read('wrangler.recorder.toml').accountId);
    expect(accountFrom(' abc ', configs)).toBe('abc');
    expect(accountFrom(undefined, [read('wrangler.mbta.toml')])).toBeNull();
  });
  it('expects the recorder\'s live/ and packs/ folders for every agency it records', () => {
    const p = expectedPrefixes()['atlas-live'];
    for (const slug of RECORDER_SLUGS) expect(p).toEqual(expect.arrayContaining([`live/${slug}/`, `packs/${slug}/`]));
  });
});

describe('expectedPrefixes and formatAge', () => {
  it('expects every agency, Kingston included, in atlas-live (CIV-1906)', () => {
    const p = expectedPrefixes();
    expect(Object.keys(p)).toEqual(['atlas-live']);
    expect(p['atlas-live']).toContain('positions/ttc/');
    expect(p['atlas-live']).toEqual(expect.arrayContaining(['kingston/', 'positions/kingston/']));
  });

  it('formats ages', () => {
    expect(formatAge(90_000)).toBe('2 min');
    expect(formatAge(5 * 3600_000)).toBe('5 h');
    expect(formatAge(10 * 86400_000)).toBe('10 days');
  });
});

describe('paused v1 prefixes (CIV-4844)', () => {
  it('marks the v1 folders the cloud recorder replaced as paused, not as the recorder\'s data', () => {
    const p = pausedPrefixes();
    for (const slug of ['ttc', 'hamilton', 'kingston', 'mbta']) expect(p[`positions/${slug}/`]).toMatch(/^paused since 2026-11-26: .*CIV-2217/);
  });

  it('never marks the recorder\'s own live/ or packs/ folders as paused', () => {
    const p = pausedPrefixes();
    for (const slug of RECORDER_SLUGS) {
      expect(p[`live/${slug}/`]).toBeUndefined();
      expect(p[`packs/${slug}/`]).toBeUndefined();
    }
  });
});

describe('the recorder\'s live/ folders once recordings are in slot files (CIV-7607)', () => {
  const FROM = LIVE_SLOT_FILE_SPANS[0].from;
  it('says where the recordings are, and nothing before the switch or for another folder', () => {
    expect(slotFileNote('live/ttc/', FROM - 1)).toBeNull();
    expect(slotFileNote('live/ttc/', FROM)).toContain('live/all/');
    expect(slotFileNote('live/all/', FROM)).toBe('every agency\'s recordings');
    expect(slotFileNote('packs/ttc/', FROM)).toBeNull();
  });
});
