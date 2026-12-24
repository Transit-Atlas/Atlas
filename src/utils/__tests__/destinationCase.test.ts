import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feedPlaceName } from '../../../shared/nameCase';
import { riderHeadsign, routeDirectionLabels } from '../../../shared/liveGrouping';
import { clearLiveDashboardCache, fetchLiveDashboard } from '../../lib/liveDashboardFetch';

// CIV-2915 (Ryan, 2026-11-25, on Live's Hamilton list: "Is this font different", then "1"): destinations a feed sends in
// capitals read in normal case for every agency, everywhere they show, keeping known short forms (GO, TTC, LRT) in capitals.
// One formatter (feedPlaceName) and one list of kept short forms (NAME_ACRONYMS in nameCase.ts).
describe('destinations in normal case (CIV-2915)', () => {
  afterEach(() => { vi.unstubAllGlobals(); clearLiveDashboardCache(); });

  it('the shared formatter cases capitals and keeps the short forms', () => {
    expect(feedPlaceName('HAMILTON GO CENTRE')).toBe('Hamilton GO Centre');
    expect(feedPlaceName('WEST HAMILTON LOOP via MCMASTER UNIVERSITY')).toBe('West Hamilton Loop via McMaster University');
    expect(feedPlaceName('UNION STATION TTC')).toBe('Union Station TTC');
    expect(feedPlaceName('LRT STATION')).toBe('LRT Station');
    // A name the feed already wrote in mixed case stays exactly as written.
    expect(feedPlaceName('Eastgate Terminal')).toBe('Eastgate Terminal');
  });

  it("Live's vehicle list and card read the trip's destination through it", () => {
    expect(riderHeadsign('HAMILTON GO CENTRE', '1')).toBe('Hamilton GO Centre');
    expect(riderHeadsign('1 KING SHORT TURN', '1')).toBeNull();
  });

  it("Live's direction names from the route's shapes read through it", () => {
    const f = (dir: number, headsign: string, coords: [number, number][]) => ({ type: 'Feature' as const, properties: { routeShortName: '1', directionId: dir, headsign }, geometry: { type: 'LineString' as const, coordinates: coords } });
    const labels = routeDirectionLabels([f(1, 'HAMILTON GO CENTRE', [[0, 0], [0.1, 0]]), f(0, 'EASTGATE SQUARE', [[0, 0], [0.1, 0]])], '1');
    expect(labels.get(1)).toBe('Hamilton GO Centre');
    expect(labels.get(0)).toBe('Eastgate Square');
  });

  it("a Live route file's direction names read through it, for every Live surface", async () => {
    const file = { status: 'ready', agency: 'hamilton', route: '1', v3: { directionLabels: { 0: 'To EASTGATE SQUARE', 1: 'To HAMILTON GO CENTRE' } } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => file })));
    const data = await fetchLiveDashboard('hamilton', '1');
    if (data.status !== 'ready') throw new Error('not ready');
    expect(data.v3.directionLabels).toEqual({ 0: 'To Eastgate Square', 1: 'To Hamilton GO Centre' });
  });

  it("the MCP's destinations and end stops read through it", () => {
    const mcpDir = resolve(__dirname, '../../../mcp/atlasData');
    const mcp = ['branches', 'stopsNear'].map(f => readFileSync(resolve(mcpDir, `${f}.ts`), 'utf8')).join('\n');
    // #2178: branch names read through the cards' one cleanup (branchPlaceName), which ends in feedPlaceName.
    // #2184: and, as the cards' formatBranchLabel, a headsign that only repeats the route's name names nothing.
    expect(mcp).toMatch(/const towardsName = [\s\S]*?branchRepeatsRouteName\(name, shortName, longName\)[\s\S]*?branchPlaceName\(name, shortName, longName\) \|\| feedPlaceName\(name\)/);
    expect(readFileSync(resolve(__dirname, '../../../shared/format.ts'), 'utf8')).toMatch(/return raw \? feedPlaceName\(raw\) : '';/);
    expect(readFileSync(resolve(__dirname, '../../../shared/format.ts'), 'utf8')).toMatch(/if \(!raw \|\| branchRepeatsRouteName\(headsign, shortName, longName\)\) return withToPrefix\(fallback\);/);
    // #2184: the headsign is cleaned before its variant is added, in both branch readings.
    expect(mcp).toMatch(/const rowTowards = [\s\S]*?=>\s*\[towardsName\(row\.headsign/);
    expect(mcp).toMatch(/const towardsOf = \(row: ShapeProperties\) => rowTowards\(/);
    expect(mcp).toMatch(/const towards = rowTowards\(row, r\.shortName, r\.longName\)/);
    expect(mcp).toMatch(/towards: g\.headsigns\.size === 1 \? towardsName\(\[\.\.\.g\.headsigns\]\[0\], r\.shortName, r\.longName\)/);
    expect(mcp).toMatch(/to: placeOrNull\(b\.to\)/);
    expect(mcp).toMatch(/towards: (?:here \? null : )?towardsName\(b\.headsign, sr\.shortName, sr\.longName\)/);
    // stop_frequency's every-route destinations, one reading for both servers since CIV-3264; #2184: cleaned with each
    // departure's own route before counting.
    const trip = readFileSync(resolve(__dirname, '../../../mcp/tripData.ts'), 'utf8');
    // CIV-5143: with the route's full name, so a headsign that is that name names nothing.
    expect(trip).toMatch(/function towardsOfDeparture[\s\S]*?branchRepeatsRouteName\(headsign, short, longName\)[\s\S]*?branchPlaceName\(headsign, short, longName\) \|\| feedPlaceName\(headsign\)/);
    // CIV-7045: one reading, for the side's destinations and for each trip's own.
    expect(trip).toMatch(/const towards = \(d: [^)]*\) => towardsOfDeparture\(d\.headsign, d\.route, /);
    expect(trip).toMatch(/towards: mostCommon\(deps\.map\(towards\)\)/);
  });
});

// #2173 (CIV-4021): a mixed-case feed's "Via" inside a name reads "via", as a name recased from capitals does; a name that
// starts with "Via" is a street and keeps it.
describe('"via" inside a destination name (#2173)', () => {
  it('lowers a mid-name "Via" in a mixed-case name, after a dash, slash or bracket too', () => {
    expect(feedPlaceName('Madrona Park Via E Union St')).toBe('Madrona Park via E Union St');
    expect(feedPlaceName('Chemainus - Via Westdowne')).toBe('Chemainus - via Westdowne');
    expect(feedPlaceName('Dwtn Mpls / North Loop / Via Front Av')).toBe('Dwtn Mpls / North Loop / via Front Av');
    expect(feedPlaceName('A Boulder Hwy Express (Via CSN Henderson)')).toBe('A Boulder Hwy Express (via CSN Henderson)');
  });
  it('keeps a name that starts with "Via" (a street) and a word that only begins with it', () => {
    expect(feedPlaceName('Via Princessa')).toBe('Via Princessa');
    expect(feedPlaceName('Via Real & Mark')).toBe('Via Real & Mark');
    expect(feedPlaceName('Viaduct Loop')).toBe('Viaduct Loop');
    expect(feedPlaceName('MADRONA PARK VIA E UNION ST')).toBe('Madrona Park via E Union St');
  });
});
