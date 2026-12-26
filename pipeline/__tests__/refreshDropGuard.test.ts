import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countArtifacts, dropGuardRefusal, type ArtifactCounts } from '../dropGuard.js';
import { refreshedFeedExpiry, stampFeedMeta } from '../refreshMeta.js';
import { applyOverrides, evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';

// refresh.ts runs its CLI on import, so these tests exercise the shared guard
// with refresh's options and pin how refresh.ts wires it up.
// CIV-4131: refresh.ts is split by job; the per-agency body lives in pipeline/refresh/*.ts, the CLI parsing in state.ts.
const refreshSource = ['pipeline/refresh.ts', 'pipeline/refresh/state.ts', 'pipeline/refresh/refreshAgency.ts'].map(f => readFileSync(resolve(f), 'utf8')).join('\n');
const reprocessSource = readFileSync(resolve('pipeline/reprocess-derived-artifacts.ts'), 'utf8');

// sct in the 2026-10-10 release dry run: 25 routes / 2283 stops live, 10 / 1010 refreshed.
const sctLive: ArtifactCounts = { stops: 2283, stopPoints: 2283, routes: 25, lines: 25 };
const sctRefreshed: ArtifactCounts = { stops: 1010, stopPoints: 1010, routes: 10, lines: 10 };

describe('refresh drop guard', () => {
  it('refuses a drop of more than 20% without --allow-drop', () => {
    expect(dropGuardRefusal(sctLive, sctRefreshed, { allowDrop: false, allowMissingLive: true }))
      .toMatch(/stops 2283 -> 1010.*lines 25 -> 10.*--allow-drop/);
  });

  it('allows the same drop with --allow-drop', () => {
    expect(dropGuardRefusal(sctLive, sctRefreshed, { allowDrop: true, allowMissingLive: true })).toBeNull();
  });

  it('allows small changes', () => {
    expect(dropGuardRefusal(sctLive, { stops: 2000, stopPoints: 2000, routes: 24, lines: 24 }, { allowDrop: false, allowMissingLive: true })).toBeNull();
  });

  it('lets refresh publish an agency with no live artifact, but reprocess refuses it', () => {
    expect(dropGuardRefusal(null, sctRefreshed, { allowDrop: false, allowMissingLive: true })).toBeNull();
    expect(dropGuardRefusal(null, sctRefreshed, { allowDrop: false, allowMissingLive: false })).toMatch(/could not be read/);
    expect(dropGuardRefusal(null, sctRefreshed, { allowDrop: true, allowMissingLive: false })).toBeNull();
  });

  it('counts routes and stops from the route and stops artifacts', () => {
    const files: Record<string, string> = {
      'atlas/sct.json': JSON.stringify({ features: [
        { geometry: { type: 'LineString' }, properties: { routeId: '1' } },
        { geometry: { type: 'Point' }, properties: {} },
      ] }),
      'atlas/sct-stops.json': JSON.stringify({ a: {}, b: {} }),
    };
    expect(countArtifacts(files['atlas/sct.json'], files['atlas/sct-stops.json'])).toEqual({ stops: 2, stopPoints: 1, routes: 1, lines: 1, stopsServed: {}, departures: {} });
  });

  it('refresh checks the release diff gate before writing any artifact, archive, metadata or history', () => {
    const guard = refreshSource.indexOf('evaluateRun(');
    expect(guard).toBeGreaterThan(0);
    for (const write of [
      'agencyUploadList(agency.slug,', // CIV-5043: the artifact uploads
      'r2PutArchiveJson(stopSnapshotKey',
      'r2PutArchive(`gtfs/archive/${agency.slug}/',
      'stampFeedMeta(agency,',
      'writeHistorySnapshot(agency.slug',
    ]) {
      const at = refreshSource.indexOf(write);
      expect(at, write).toBeGreaterThan(guard);
    }
    expect(refreshSource).toMatch(/allowMissingLive: true/);
    // --allow and --allow-drop are parsed out before slugs are read.
    expect(refreshSource).toMatch(/const rawArgs = gateOverrides\.rest;/);
  });

  it('reprocess keeps refusing when live data cannot be read, and gates the whole batch before any R2 write', () => {
    // CIV-4317: only a named dry run with --include-unrefreshed may build an agency with no live data; a write never can
    // (reprocessAllowsMissingLive is false with --write, archiveSelection.test.ts).
    expect(reprocessSource).toMatch(/evaluateRun\(\{[\s\S]*?allowMissingLive: reprocessAllowsMissingLive\(includeUnrefreshed, writeToR2\),/);
    const gate = reprocessSource.indexOf('await gateProcessedRows(rows');
    const publish = reprocessSource.indexOf('publishRow(row,');
    expect(gate).toBeGreaterThan(0);
    expect(publish).toBeGreaterThan(gate);
    // The only R2 artifact write is inside publishRow.
    expect(reprocessSource.match(/r2Put\(/g)).toHaveLength(1);
    expect(reprocessSource.indexOf('r2Put(')).toBeGreaterThan(reprocessSource.indexOf('async function publishRow'));
  });

  it('reprocess --write applies the country-launch gate before processing and before any write (#668)', () => {
    expect(reprocessSource.indexOf('reprocessCountryLaunchSkip(')).toBeLessThan(reprocessSource.indexOf('const targets ='));
    expect(reprocessSource).toMatch(/const targets = selected\.filter\(agency => shouldProcess\(agency\) && !countrySkips\.has\(agency\.slug\)\)/);
    const assertAt = reprocessSource.indexOf('assertCountryMayWriteToR2({');
    expect(assertAt).toBeGreaterThan(reprocessSource.indexOf('async function publishRow'));
    expect(reprocessSource.indexOf('r2Put(')).toBeGreaterThan(assertAt);
  });

  // CIV-7610: the gate is one function (releaseGateRun.ts) that the build runs before its first upload and publish runs before it moves
  // the pointer. Each file is read as text, so taking the call out, or putting it too late, fails here.
  describe('the release diff gate stops a release in both places', () => {
    const read = (f: string) => readFileSync(resolve(f), 'utf8');
    const real = {
      publish: read('pipeline/publish-data-release.ts'), gate: read('pipeline/releaseGateRun.ts'),
      preflight: read('pipeline/releasePreflight.ts'), build: read('pipeline/build-pmtiles.ts').slice(read('pipeline/build-pmtiles.ts').indexOf('async function main(')),
    };
    const GATE = 'await runReleaseGate({', POINTER = 'await r2Put(RELEASE_POINTER_KEY,', PREFLIGHT = 'await releasePreflight({', UPLOAD = 'await uploadRelease(';
    // CIV-6671: the refusal reads what is still blocked after future-start agencies are kept on live.
    const REFUSAL = 'if (stillBlocked.length) {\n  throw new Error(`Refusing to publish data release', EARLY_REFUSAL = 'if (blocked.length) {\n    refuse(';
    /** Each piece once, one after the other. */
    const inOrder = (source: string, ...pieces: string[]) =>
      pieces.every((piece, i) => source.split(piece).length === 2 && (i === 0 || source.indexOf(piece) > source.indexOf(pieces[i - 1])));
    const wrong = ({ publish, gate, preflight, build }: typeof real) => [
      inOrder(publish, 'blocked: stillBlocked } = await runReleaseGate({', REFUSAL, POINTER) ? '' : 'publish',
      inOrder(gate, 'await evaluateRun({', 'blocked: stillBlocked } = keepOnLive(gateResult)', 'return { kept, keptFrom, blocked: stillBlocked') ? '' : 'gate',
      inOrder(preflight, 'blocked } = await runReleaseGate({', EARLY_REFUSAL) ? '' : 'preflight',
      inOrder(build, PREFLIGHT, UPLOAD) ? '' : 'build',
    ].filter(Boolean);
    const without = (source: string, piece: string) => { expect(source).toContain(piece); return source.replace(piece, 'void ({'); };
    /** The piece moved to the end, behind the pointer or the upload. */
    const last = (source: string, piece: string) => `${without(source, piece)}\n${piece}`;

    it('publish runs it before moving the pointer, and the build before its first upload', () => {
      expect(wrong(real)).toEqual([]);
    });

    it('fails when the gate or its refusal is taken out, or comes after the pointer or the upload', () => {
      expect(wrong({ ...real, publish: without(real.publish, GATE) })).toEqual(['publish']);
      expect(wrong({ ...real, publish: without(real.publish, REFUSAL) })).toEqual(['publish']);
      expect(wrong({ ...real, publish: last(real.publish, 'blocked: stillBlocked } = await runReleaseGate({') })).toEqual(['publish']);
      expect(wrong({ ...real, publish: last(real.publish, REFUSAL) })).toEqual(['publish']);
      expect(wrong({ ...real, publish: `${POINTER}\n${real.publish}` })).toEqual(['publish']);
      expect(wrong({ ...real, gate: without(real.gate, 'await evaluateRun({') })).toEqual(['gate']);
      expect(wrong({ ...real, preflight: without(real.preflight, GATE) })).toEqual(['preflight']);
      expect(wrong({ ...real, preflight: without(real.preflight, EARLY_REFUSAL) })).toEqual(['preflight']);
      expect(wrong({ ...real, build: without(real.build, PREFLIGHT) })).toEqual(['build']);
      expect(wrong({ ...real, build: last(real.build, PREFLIGHT) })).toEqual(['build']);
    });
  });

  it('refresh-release forwards gate overrides to publish and never reads them as slugs', () => {
    const releaseSource = readFileSync(resolve('pipeline/refresh-release.ts'), 'utf8');
    expect(releaseSource).toMatch(/requestedSlugs = overrides\.rest\.filter/);
    expect(releaseSource).toMatch(/run\('publish-data-release', overrideArgs\(overrides\)\)/);
  });
});

describe('refresh gate reads the expiry refresh records (#1304)', () => {
  // MAX (2026-11-02 weekly refresh): feed_info ends 20350201, calendar.txt's last service date is 20250531.
  const max = { feedExpiry: '20350201', peekedExpiry: '20350201', calendarExpiry: '20350201', calendarOnlyEnd: '20250531', todayYmd: '2026-11-02' };
  const live: ArtifactSummary = { counts: { stops: 1224, stopPoints: 1224, routes: 18 }, modes: ['Bus'], contentHash: 'live', routeSignatures: [], weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null };

  it('gives the gate the same end stampFeedMeta records', () => {
    expect(refreshedFeedExpiry(max)).toBe('20250531');
    const agency = { slug: 'max-transit' } as Parameters<typeof stampFeedMeta>[0];
    stampFeedMeta(agency, { ...max, feedVersion: '20240531', peekedVersion: '20240531' });
    expect(agency.lastFeedExpiry).toBe(refreshedFeedExpiry(max));
  });

  it('refuses MAX\'s changed output at refresh, so it keeps its live file and the publish only warns', () => {
    const changed: ArtifactSummary = { ...live, contentHash: 'rebuilt' };
    const atRefresh = evaluateAgency({ slug: 'max-transit', live, next: changed, service: { end: refreshedFeedExpiry(max) }, allowMissingLive: true }, [], '20261102');
    expect(applyOverrides(atRefresh, { allow: [], allowDrop: false }).blocked).toEqual(['max-transit']);
    // The release then carries the live file: unchanged, so expired is yellow and the publish goes ahead.
    const atPublish = evaluateAgency({ slug: 'max-transit', live, next: live, service: { end: '20250531' }, allowMissingLive: true }, [], '20261102');
    expect(applyOverrides(atPublish, { allow: [], allowDrop: false }).blocked).toEqual([]);
  });

  it('refresh.ts passes that end to its gate', () => {
    expect(refreshSource).toMatch(/const serviceEnd = refreshedFeedExpiry\(\{ feedExpiry, peekedExpiry, .*calendarExpiry: keptCalendarExpiry, calendarOnlyEnd \}\);/);
    expect(refreshSource).toMatch(/const service: ServiceWindow = \{ start: feedStart, end: serviceEnd,/);
  });
});

describe('refresh wiring for the zip-hash unchanged check (#1423)', () => {
  it('compares the downloaded zip with the recorded archive key and records the key it processes', () => {
    expect(refreshSource).toMatch(/const feedDigest = rawFeedDigest\(buf\);/);
    expect(refreshSource).toMatch(/zipDigest: feedDigest,\s*lastRawArchiveKey: agency\.lastRawArchiveKey,/);
    expect(refreshSource).toMatch(/archivedRawKey: rawArchiveKeyDigest\(agency\.lastRawArchiveKey\) \? null : await newestArchivedRawKey\(agency, expiryToday\),/);
    expect(refreshSource).toMatch(/rawArchiveKey: archiveKey,\s*contentKey: feedContentKey,\s*configKey,\s*\}\);/);
    expect(refreshSource).toMatch(/const feedContentKey = zipContentKey\(buf\);/);
    expect(refreshSource).toMatch(/contentKey: feedContentKey,\s*lastFeedContentKey: agency\.lastFeedContentKey,/);
  });
});

describe('refresh reads "changed" from the feed contents for its bookkeeping (#1429)', () => {
  it('passes one contentsChanged answer to the obtained date, the review flag and the override note', () => {
    expect(refreshSource).toMatch(/const contentsChanged = feedContentsChanged\(\{\s*contentKey: feedContentKey, lastFeedContentKey: agency\.lastFeedContentKey,\s*zipDigest: feedDigest, lastRawArchiveKey: agency\.lastRawArchiveKey,\s*\}\)\?\.changed \?\? null;/);
    expect(refreshSource).toMatch(/const newFile = isNewFeedFile\(agency, peekedExpiry, peekedVersion, contentsChanged\);/);
    expect(refreshSource).toMatch(/clearOverrideUserFacingOnFeedChange\(agency, peekedExpiry, peekedVersion, contentsChanged\)/);
    expect(refreshSource).toMatch(/const feedChanged = upstreamFeedChanged\(agency, peekedExpiry, peekedVersion, contentsChanged\);/);
    // The feed's own end date or version alone no longer decides when the contents are recorded.
    expect(refreshSource).not.toMatch(/const newFile = \(peekedVersion/);
  });
});
