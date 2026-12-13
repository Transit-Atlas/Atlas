import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkMcpRelease } from '../mcpRelease';
import { ACCEPTED_TILE_RULES_VERSIONS, ROUTE_ARTIFACT_SCHEMA_VERSION } from '../artifactSchema';

const ORIGIN = 'https://data.example';
const pointer = {
  releaseId: 'release-x',
  pmtilesKey: 'atlas/releases/release-x/atlas.pmtiles',
  overviewPmtilesKey: 'atlas/releases/release-x/atlas-overview.pmtiles',
  agencyPrefix: 'atlas/releases/release-x/agencies',
  routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
  tileRulesVersion: ACCEPTED_TILE_RULES_VERSIONS[ACCEPTED_TILE_RULES_VERSIONS.length - 1],
};

function stub(body: unknown, manifestOk = true, pointerStatus = 200) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/atlas/release.json')) return new Response(JSON.stringify(body), { status: pointerStatus });
    return new Response('{}', { status: manifestOk ? 200 : 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('checkMcpRelease (CIV-3019: the MCP refuses what the map refuses)', () => {
  it('is ready when the pointer is one this code reads and its MCP files are up', async () => {
    stub(pointer);
    expect(await checkMcpRelease(ORIGIN)).toEqual({ kind: 'ready', releaseId: 'release-x', base: `${ORIGIN}/atlas/releases/release-x/mcp` });
  });

  it('is not ready while the MCP files are missing', async () => {
    stub(pointer, false);
    expect(await checkMcpRelease(ORIGIN)).toEqual({ kind: 'notReady', releaseId: 'release-x' });
  });

  it('refuses a release built under another artifact schema, without reading its manifest', async () => {
    const fetchMock = stub({ ...pointer, routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION + 1 });
    expect(await checkMcpRelease(ORIGIN)).toEqual({ kind: 'incompatible', releaseId: 'release-x' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a release built under tile rules this code does not accept', async () => {
    stub({ ...pointer, tileRulesVersion: -1 });
    expect((await checkMcpRelease(ORIGIN)).kind).toBe('incompatible');
  });

  it('still throws when the pointer cannot be read', async () => {
    stub({}, true, 500);
    await expect(checkMcpRelease(ORIGIN)).rejects.toThrow(/could not be read \(500\)/);
  });
});

describe('pointer recheck (CIV-2976 N3)', () => {
  it('the hosted Worker rechecks the pointer on the shared interval, not a typed copy', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync('workers/atlas-mcp/src/index.ts', 'utf8');
    expect(source).toContain('POINTER_TTL_SECONDS = MCP_POINTER_RECHECK_MS / 1000');
    expect(source).not.toMatch(/POINTER_TTL_SECONDS = \d/);
  });
});

describe('fallback to an earlier release (CIV-4939, #1524)', () => {
  const earlier = (id: string, over: Record<string, unknown> = {}) => ({ ...pointer, releaseId: id, pmtilesKey: `atlas/releases/${id}/atlas.pmtiles`, overviewPmtilesKey: `atlas/releases/${id}/atlas-overview.pmtiles`, agencyPrefix: `atlas/releases/${id}/agencies`, ...over });
  /** Pointer at release-x with no MCP files; the history lists older releases; `withFiles` have their MCP manifest up. */
  function stubHistory(manifests: Record<string, unknown>, withFiles: string[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (url.endsWith('/atlas/release.json')) return ok(pointer);
      if (url.endsWith('/atlas/release-history.json')) return ok(['release-a', 'release-b', 'release-x'].map((releaseId, i) => ({ releaseId, generatedAt: `2026-12-0${i + 1}T00:00:00Z` })));
      const mcp = url.match(/releases\/([^/]+)\/mcp\/manifest\.json$/);
      if (mcp) return withFiles.includes(mcp[1]) ? ok({ builtAt: '2026-12-08T00:00:00Z' }) : new Response(null, { status: 404 });
      const rel = url.match(/releases\/([^/]+)\/manifest\.json$/);
      if (rel && manifests[rel[1]]) return ok(manifests[rel[1]]);
      return new Response(null, { status: 404 });
    }));
  }

  it('answers from the newest earlier release with MCP files while the pointer\'s release has none', async () => {
    stubHistory({ 'release-a': earlier('release-a'), 'release-b': earlier('release-b') }, ['release-a', 'release-b']);
    expect(await checkMcpRelease(ORIGIN)).toEqual({ kind: 'ready', releaseId: 'release-b', base: `${ORIGIN}/atlas/releases/release-b/mcp`, builtAt: '2026-12-08T00:00:00Z', fallbackFrom: 'release-x' });
  });

  it('skips an earlier release this code can\'t read, or one without MCP files', async () => {
    stubHistory({ 'release-a': earlier('release-a'), 'release-b': earlier('release-b', { routeArtifactSchemaVersion: -1 }) }, ['release-a', 'release-b']);
    expect((await checkMcpRelease(ORIGIN) as { releaseId: string }).releaseId).toBe('release-a');
    stubHistory({ 'release-a': earlier('release-a'), 'release-b': earlier('release-b') }, []);
    expect(await checkMcpRelease(ORIGIN)).toEqual({ kind: 'notReady', releaseId: 'release-x' });
  });
});
