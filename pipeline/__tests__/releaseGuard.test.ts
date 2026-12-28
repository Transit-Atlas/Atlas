import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../shared/artifactSchema';
import {
  publicAgenciesExcludedFromRelease,
  publicAgenciesMissingFromRelease,
  readMcpHealth,
  MCP_HEALTH_RETRY_MS,
  MCP_HEALTH_TRIES,
  askReleaseFile,
  releaseFileExists,
  releasePublishError,
  type PublishEvidence,
  type ReleaseManifest,
} from '../releaseGuard';
import { TILE_RULES_PIN, tileRulesFingerprint } from './tileRulesBehaviour';

const manifest: ReleaseManifest = {
  releaseId: 'release-b',
  generatedAt: '2026-10-10T12:00:00.000Z',
  routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
  tileRulesVersion: TILE_RULES_VERSION,
  codeVersion: 'abc123',
  pmtilesKey: 'atlas/releases/release-b/atlas.pmtiles',
  overviewPmtilesKey: 'atlas/releases/release-b/atlas-overview.pmtiles',
  agencyPrefix: 'atlas/releases/release-b/agencies',
};

function evidence(overrides: Partial<PublishEvidence> = {}): PublishEvidence {
  return {
    local: manifest,
    remote: { ...manifest },
    current: { releaseId: 'release-a', generatedAt: '2026-10-09T05:21:01.950Z' },
    pmtilesName: 'release-b',
    overviewPmtilesName: 'release-b',
    agencyStamps: { ttc: 'release-b', yrt: 'release-b' },
    codeVersion: 'abc123',
    ...overrides,
  };
}

describe('releasePublishError', () => {
  it('allows a release whose tiles and agency data were built together', () => {
    expect(releasePublishError(evidence())).toBeNull();
    expect(releasePublishError(evidence({ current: null }))).toBeNull();
  });

  it('refuses tiles that were not built with this release (stale or rebuilt separately)', () => {
    expect(releasePublishError(evidence({ pmtilesName: 'release-a' }))).toContain('not stamped');
    expect(releasePublishError(evidence({ overviewPmtilesName: undefined }))).toContain('not stamped');
  });

  it('refuses agency data that was not built with these tiles', () => {
    expect(releasePublishError(evidence({ agencyStamps: { ttc: 'release-b', yrt: undefined } }))).toContain('yrt=undefined');
    expect(releasePublishError(evidence({ agencyStamps: { ttc: 'missing' } }))).toContain('ttc=missing');
    expect(releasePublishError(evidence({ agencyStamps: {} }))).toContain('No agency snapshots');
    // CIV-321: a beta sections file copied into the release must carry the release's stamp too.
    expect(releasePublishError(evidence({ agencyStamps: { ttc: 'release-b', 'ttc-sections': 'release-a' } }))).toContain('ttc-sections=release-a');
    expect(releasePublishError(evidence({ agencyStamps: { ttc: 'release-b', 'ttc-sections': 'release-b' } }))).toBeNull();
  });

  it('refuses a half-finished upload or a leftover local manifest', () => {
    expect(releasePublishError(evidence({ remote: null }))).toContain('did not finish');
    expect(releasePublishError(evidence({ remote: { ...manifest, generatedAt: '2026-10-10T13:00:00.000Z' } }))).toContain('differs');
  });

  it('refuses tiles built under different tile rules or schema than this code', () => {
    expect(releasePublishError(evidence({ local: { ...manifest, tileRulesVersion: TILE_RULES_VERSION + 1 } }))).toContain('tile rules');
    expect(releasePublishError(evidence({ local: { ...manifest, tileRulesVersion: undefined } }))).toContain('tile rules');
    expect(releasePublishError(evidence({ local: { ...manifest, routeArtifactSchemaVersion: 1 } }))).toContain('route schema');
  });

  it('refuses publishing from different code than built the release', () => {
    expect(releasePublishError(evidence({ codeVersion: 'def456' }))).toContain('built from abc123');
  });

  it('refuses rolling back to an older or equal release', () => {
    expect(releasePublishError(evidence({ current: { releaseId: 'release-c', generatedAt: '2026-10-11T00:00:00.000Z' } }))).toContain('roll back');
    expect(releasePublishError(evidence({ current: { releaseId: 'release-b', generatedAt: manifest.generatedAt } }))).toContain('roll back');
  });

  it('refuses a manifest whose keys point outside its own release folder', () => {
    expect(releasePublishError(evidence({ local: { ...manifest, pmtilesKey: 'atlas.pmtiles' } }))).toContain('keys');
    expect(releasePublishError(evidence({ local: { ...manifest, releaseId: 'local-abc' } }))).toContain('releaseId');
  });
});

describe('tile rules fingerprint', () => {
  // CIV-5078: the fingerprint hashes what the tile rules produce over fixed inputs (tileRulesBehaviour.ts), so comments,
  // types, refactors and file moves leave it alone. If it changes, a tile value would change:
  //  - if older apps or older tiles would read it differently (for example the worst-direction rule in #601), bump
  //    TILE_RULES_VERSION in shared/artifactSchema.ts. The deployed app then shows no route data until a release built
  //    with the new rules is published (npm run refresh-release, or the "Feeds: download new feeds" workflow);
  //  - if they wouldn't (a new key older apps ignore, as for #710), update the fingerprint in TILE_RULES_PIN only.
  // The notes below are the history of the old source-text hash, kept for the version decisions they record.
  // #710 added pws_<period> (partial-weekday service) keys and the overview allowlist entry.
  // No version bump: older tiles lack pws and evaluate exactly as before, and older apps
  // ignore the new keys.
  // CIV-82 strips the new shared-stretch keys from tiles (JSON only). Tile properties are
  // unchanged, so the version stays and only the hash is recomputed. The CIV-82 phase 2 rule
  // text in worstDirection.ts / routeHeadwayFilter.ts is comment-only, and routeFilterHeadway
  // caching its per-period expression changes no value: hash only.
  // CIV-97 keeps only scalar and flat period keys in route tiles and drops the corridors layer.
  // No version bump: every value the client reads from a tile is unchanged, the dropped nested
  // tables were only ever read from agency JSON (never from tile features), and no code reads a
  // corridors tile layer. Older tiles still draw with this app, and tiles built under this change
  // draw with the previous app, so the switch needs no dual-version window.
  // #749 changes the all-day worst-direction headline (a tile property): version 3.
  // #840 only adds a Cache-Control header to the release archive uploads; no tile value changes: hash only.
  // #720 reclasses service (one-departure patterns drawn as one-off, rush-hour-only as limited), which
  // changes which routes the class filters show from the tiles: version 4, after the app accepted 4.
  // #899 adds the worstDirectionMiddayCap key and an all-day filter clause that reads it. No
  // version bump, as for #710's pws keys: older tiles lack the key and evaluate exactly as before,
  // and older apps ignore it; the overview tiles keep it too. Hash only.
  // Frequency focus step 2a: a pool member without a coverage value no longer opens the route's
  // full-window wait to every sibling, which changes worstDirectionPeriodCoverageHeadway in tiles:
  // version 5, bumped once for the whole focus branch.
  // CIV-6069 adds temporaryService and temporaryUntil for the route card's note. No version bump: no existing tile value
  // changes, older tiles lack them (no note), and older apps ignore them.
  // Step 3 strips its shadow stretch keys in prepareAgencyRoutesForTiles; the tile allowlist already
  // left them out, so no tile value changes: hash only.
  // Step 5a adds the rv_/rr_ route filter keys and reads them first in the period filter: a tile
  // change, covered by the same version 5 bump (one bump for the whole focus branch).
  // Step 6 adds routeAllDayHeadway and routeMiddayCap, read first by the all-day filter: same bump.
  // #897 keeps a withheld sparse overnight period (no value, unsteady flag) in the coverage pool, so the
  // stamp reads what it read before the value was withheld; data built earlier has no such period: hash only.
  // CIV-321 copies the beta sections file into the release beside the route file; no tile value
  // changes: hash only.
  // CIV-1006 adds the bookingRequired key, read first by the mode expression. No version bump, as for
  // #899: older tiles lack the key and evaluate exactly as before, and older apps ignore it. Hash only.
  // #1147 moves stop grouping into stopClustering.ts and caps each group at 250 m. hubId and isHubRef
  // values change, but they are only ever set at tile build and never re-derived by the app, so any
  // app draws any tiles as before (older tiles keep their larger groups): hash only.
  // CIV-1048 writes the search index beside the release files; no tile value changes: hash only.
  // CIV-1135 adds an 'in' operator and evaluateMapFilter to routeHeadwayFilter.ts's evaluator for the route
  // counter. The tile build only calls normalizeRouteFilterFeatures there, which is unchanged, and no tile expression
  // used 'in' (it threw before): no tile value changes, hash only.
  // CIV-522 lets build-pmtiles read a rebuild's staged agency files instead of the published ones; it
  // changes where the files come from, not what is baked into the tiles: hash only.
  // #1192 writes an empty sections file for an agency that has none, beside the route file; it is a
  // separate JSON the app reads, never tile content: hash only.
  // CIV-1229 removed the ignored per-feature minzoom; tile output unchanged.
  // CIV-1329 / #1322 adds the nightService90 key, read with the 30/60 flags by the Overnight filter. No version bump, as
  // for #899: older tiles lack the key and evaluate on their 30/60 flags, and older apps ignore it. Hash only.
  // CIV-1579 adds the tv_<period> keys (the trunk's filter value, shadow: nothing reads them yet). No version bump, as for
  // #710: older tiles lack the keys and older apps ignore them; rv_ and every other tile value are unchanged. Hash only.
  // CIV-4437 makes build-pmtiles copy the per-stop edges file into the release (a sidecar the stop card fetches). No tile
  // property changes: hash only.
  // CIV-1811 moves the daytime period list into shared/rules/periods.ts; worstDirection.ts now imports it instead of
  // typing it. Same four keys, no tile value changes (checked against the previous tree): hash only.
  // CIV-1822: the beta and dev filter reads tv_ (TRUNK_FILTER_ENABLED). No version bump: the tiles are unchanged, tiles
  // without tv_ fall back to rv_, and public reads rv_ as before. Hash only.
  // CIV-238 adds the ewf_<period> keys (the grades a period's first or last wait breaks) and a filter clause that reads
  // them. No version bump, as for #899: no existing tile value changes, older tiles lack the keys and evaluate exactly as
  // before (the clause is skipped without them), and older apps ignore them. Hash only.
  // CIV-3017: flag check in build-pmtiles only, no tile change: hash only.
  // CIV-2995 records the staged run a release was built from (sourcePrefix) in its manifest; the manifest is not tile
  // content: hash only.
  // CIV-3695 adds readingKeptAt to routeHeadwayFilter.ts, a new export only the MCP calls; no existing function or tile
  // value changes: hash only.
  // CIV-3685 adds routeFilterColourHeadway (the colour reading for the app's lines and dots) and teaches the in-memory
  // evaluator > and >=; build-pmtiles calls neither, so no tile value changes: hash only. The filter's monotonic edge-wait
  // check lives in tileFilterExprs.ts, read by the app at load, and reads the same baked ewf_ values.
  // CIV-3892 adds clearTooFewNoStretchPeriods to normalizeRouteFilterFeatures (run by build-pmtiles): a no-stretch route
  // direction with under 3 own trips in a period gets a null worst-direction value and coverage, a tile property: version 6,
  // with 5 still accepted until the first version-6 release is published (the CIV-3213 rebuild batch).
  // CIV-4128 moved STRETCH_SHADOW_KEYS from tripSets to tripSetShadow; prepareAgencyRoutesForTiles only changes
  // its import path, and the dry run compared identical tiles: hash only.
  // CIV-4408 (#2230) reads a direction's period coverage at its main stretch where that stretch runs steadily through the
  // period, which changes worstDirectionPeriodCoverageHeadway in tiles (21 route-periods on Dec 6 data): version 7, with 6
  // still accepted until the first version-7 release is published.
  // worstDirection.ts names its under-3-hours midday reading check MIDDAY_READING_MAX_WAIT (same 3 * 60, same <): hash only.
  // CIV-3748 adds the srv_<period> keys (a steady card row's own number) and a filter clause that reads them first. No
  // version bump, as for CIV-238: no existing tile value changes, older tiles lack the keys and evaluate exactly as before,
  // and older apps ignore them. Hash only.
  // CIV-4820 skips partial-weekday rows in clearTooFewNoStretchPeriods. No version bump: on today's releases those rows read
  // 0 trips and never took part, so every tile value evaluates as before; the newer one-trip rows evaluate as main did. Hash only.
  // CIV-5044 moves build-pmtiles' Feature/FeatureCollection types to pmtilesFeatures.ts (types only, no tile value). Hash only.
  // CIV-4813 moves edgeWaits.ts and tierDeterminer.ts from pipeline/ to shared/ (file move, no tile value); only
  // pmtilesProps.ts' comment naming edgeWaits' path changes here. Hash only.
  // CIV-6207: overview tiles now carry every fact the filter reads (buildOverviewRoutes picks with
  // pickOverviewRouteProperties instead of its own hand list, which dropped tv_/ewf_/routeHasLimitedDirection/
  // bookingRequired). No version bump, as for #899: the detailed tile values are unchanged, older overview
  // tiles lack the keys and evaluate on their fallbacks exactly as before, and older apps ignore the extra
  // keys. Hash only.
  it('changes only together with a deliberate TILE_RULES_VERSION decision', () => {
    expect({ version: TILE_RULES_VERSION, fingerprint: tileRulesFingerprint() }).toEqual(TILE_RULES_PIN);
  });
});

describe('public agencies without a release file (#759)', () => {
  const refreshed = { lastFeedExpiry: '20271231', lastRefreshedAt: '2026-10-12' };
  const agencies: Array<Record<string, unknown>> = [
    { slug: 'ttc', ...refreshed },
    { slug: 'yrt', ...refreshed },
    { slug: 'fort-bend', ...refreshed, pmtilesPending: true },
    { slug: 'unregistered-city' },
    { slug: 'siskiyou', ...refreshed, pmtilesPending: true, shows: 'mac', issueUrl: 'https://github.com/Transit-Atlas/Atlas/issues/492' },
    { slug: 'new-feed', ...refreshed, staged: true },
  ];

  it('fails a public agency with no file in the release', () => {
    const releaseFiles = new Set(['ttc']);
    expect(publicAgenciesMissingFromRelease(agencies, slug => releaseFiles.has(slug))).toEqual(['yrt', 'fort-bend', 'unregistered-city']);
  });

  it('passes hidden and staged agencies that have no file', () => {
    const releaseFiles = new Set(['ttc', 'yrt', 'fort-bend', 'unregistered-city']);
    expect(publicAgenciesMissingFromRelease(agencies, slug => releaseFiles.has(slug))).toEqual([]);
  });

  it('passes an agency that was not refreshed but still has its older file in the release', () => {
    const stale = [{ slug: 'ttc', lastFeedExpiry: '20250101', lastRefreshedAt: '2025-06-01' }];
    expect(publicAgenciesMissingFromRelease(stale, slug => slug === 'ttc')).toEqual([]);
  });

  it('flags public agencies build-pmtiles never copies into a release', () => {
    expect(publicAgenciesExcludedFromRelease(agencies)).toEqual(['fort-bend', 'unregistered-city']);
  });
});

describe('releaseFileExists', () => {
  const url = 'https://data.example/atlas/releases/release-b/agencies/ttc.json';
  const respond = (...statuses: Array<number | Error>) => {
    const calls: number[] = [];
    const fetchImpl = (async () => {
      const next = statuses[Math.min(calls.length, statuses.length - 1)];
      calls.push(calls.length);
      if (next instanceof Error) throw next;
      return new Response(null, { status: next, headers: next === 429 ? { 'retry-after': '2' } : {} });
    }) as unknown as typeof fetch;
    return { fetchImpl, calls };
  };
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); };

  it('returns false on 404 and true on 200', async () => {
    expect(await releaseFileExists(url, { ...respond(404), sleep })).toBe(false);
    expect(await releaseFileExists(url, { ...respond(200), sleep })).toBe(true);
  });

  it('retries a 429, honouring Retry-After, then succeeds', async () => {
    waits.length = 0;
    const stub = respond(429, 200);
    expect(await releaseFileExists(url, { ...stub, sleep })).toBe(true);
    expect(stub.calls.length).toBe(2);
    expect(waits).toEqual([2000]);
  });

  it('retries a network error, then succeeds', async () => {
    expect(await releaseFileExists(url, { ...respond(new TypeError('fetch failed'), 200), sleep })).toBe(true);
  });

  it('throws after persistent 5xx', async () => {
    waits.length = 0;
    const stub = respond(503);
    await expect(releaseFileExists(url, { ...stub, sleep, retries: 4 })).rejects.toThrow(/after 5 attempts: HTTP 503/);
    expect(stub.calls.length).toBe(5);
    expect(waits).toEqual([1000, 2000, 4000, 8000]);
  });

  it('throws at once on a non-retryable status', async () => {
    const stub = respond(403);
    await expect(releaseFileExists(url, { ...stub, sleep })).rejects.toThrow(/HTTP 403/);
    expect(stub.calls.length).toBe(1);
  });
});

// A blip in the hosted MCP's /health at the end of a refresh held a whole release (run 47890821056).
describe('readMcpHealth', () => {
  const answering = (...answers: unknown[]) => {
    const calls: number[] = [];
    return { calls, ask: async () => { calls.push(calls.length); return answers[calls.length - 1] ?? null; } };
  };
  const waits: number[] = [];
  const wait = async (ms: number) => { waits.push(ms); };

  it('asks again after no answer and returns the first answer', async () => {
    waits.length = 0;
    const health = { ok: true, build: 'abc1234' };
    const stub = answering(null, null, health);
    await expect(readMcpHealth(stub.ask, MCP_HEALTH_TRIES, MCP_HEALTH_RETRY_MS, wait)).resolves.toBe(health);
    expect(stub.calls.length).toBe(3);
    expect(waits).toEqual([MCP_HEALTH_RETRY_MS, MCP_HEALTH_RETRY_MS]);
  });

  it('gives up with null after every try fails, so the guard still refuses', async () => {
    waits.length = 0;
    const stub = answering();
    await expect(readMcpHealth(stub.ask, MCP_HEALTH_TRIES, MCP_HEALTH_RETRY_MS, wait)).resolves.toBeNull();
    expect(stub.calls.length).toBe(MCP_HEALTH_TRIES);
    expect(waits.length).toBe(MCP_HEALTH_TRIES - 1);
  });

  it('does not retry an answer, even one from an older MCP that does not say what it reads', async () => {
    waits.length = 0;
    const stub = answering({ ok: true });
    await expect(readMcpHealth(stub.ask, MCP_HEALTH_TRIES, MCP_HEALTH_RETRY_MS, wait)).resolves.toEqual({ ok: true });
    expect(stub.calls.length).toBe(1);
    expect(waits).toEqual([]);
  });

  it('tries 3 times, 30 seconds apart', () => {
    expect(MCP_HEALTH_TRIES).toBe(3);
    expect(MCP_HEALTH_RETRY_MS).toBe(30_000);
  });
});

// CIV-7851: the read of the live release's file, against a server that really answers 429.
describe('askReleaseFile', () => {
  const asked: string[] = [];
  let answers: number[] = [], server: Server, url = '';
  beforeAll(async () => {
    server = createServer((req, res) => {
      asked.push(req.method!);
      res.writeHead(answers.length > 1 ? answers.shift()! : answers[0], { 'content-type': 'application/json' }).end('{"releaseId":"release-a"}');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/atlas/release.json`;
  });
  afterAll(() => new Promise(done => server.close(done)));
  const waits: number[] = [];
  const ask = (...statuses: number[]) => {
    answers = statuses; asked.length = waits.length = 0;
    return askReleaseFile(url, 'GET', { sleep: async ms => { waits.push(ms); } });
  };

  it('reads the file after a 429 and a 500, with the waits the file checks use', async () => {
    expect(await (await ask(429, 500, 200))!.json()).toEqual({ releaseId: 'release-a' });
    expect(asked).toEqual(['GET', 'GET', 'GET']);
    expect(waits).toEqual([1000, 2000]);
  });

  it('stops after a 429 every time, naming the file', async () => {
    await expect(ask(429)).rejects.toThrow(/^Could not read http.*\/atlas\/release\.json after 5 attempts: HTTP 429$/);
    expect(waits).toEqual([1000, 2000, 4000, 8000]);
  });

  it('says a 404 is not there, and stops at once on a 403', async () => {
    expect(await ask(404)).toBeNull();
    await expect(ask(403)).rejects.toThrow('HTTP 403');
    expect(asked).toHaveLength(1);
  });
});
