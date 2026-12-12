import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import {
  mdbFeedIdsOf,
  missingPeriodRoutes,
  periodMainRoutes,
  pickMdbSourceAcross,
  zipHistoryRouteKeys,
  type ArchiveFeed,
} from '../history-v2-fetch-pinned';

// CIV-5249: History searched only TTC's surface-only Mobility Database feed (mdb-2253), so a period rebuilt from it
// would lose the subway. Agencies may list several feed ids in order, and a picked zip must hold the period's routes.

const feed = (url: string, startDate: string, endDate: string, downloaded: string): ArchiveFeed =>
  ({ url, startDate, endDate, version: `downloaded ${downloaded.slice(0, 4)}-${downloaded.slice(4, 6)}-${downloaded.slice(6)}` });

async function zipWithRoutes(rows: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('routes.txt', `route_id,route_short_name,route_long_name\n${rows}`);
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
}

describe('mdbFeedIdsOf', () => {
  it('lists historyMdbFeedIds in order when the config has them', () => {
    expect(mdbFeedIdsOf({ historyMdbFeedIds: ['mdb-732', 'mdb-2253'], mdbFeedUrl: 'https://files.mobilitydatabase.org/mdb-2253/latest.zip' })).toEqual(['mdb-732', 'mdb-2253']);
  });
  it('falls back to the one id mdbFeedUrl names', () => {
    expect(mdbFeedIdsOf({ mdbFeedUrl: 'https://files.mobilitydatabase.org/mdb-728/latest.zip' })).toEqual(['mdb-728']);
    expect(mdbFeedIdsOf({})).toEqual([]);
  });
  it("TTC searches the full feed before the surface-only one", () => {
    const ttc = JSON.parse(readFileSync(resolve('config/agencies/ttc.json'), 'utf8'));
    expect(mdbFeedIdsOf(ttc)).toEqual(['mdb-732', 'mdb-2253']);
  });
});

describe('pickMdbSourceAcross', () => {
  const full = { id: 'mdb-732', feeds: [feed('https://mdb/732/a.zip', '20250901', '20251231', '20250905')] };
  const surface = { id: 'mdb-2253', feeds: [feed('https://mdb/2253/a.zip', '20250901', '20251231', '20250902')] };

  it('takes the first id with a dataset in force, and keeps the others as candidates', () => {
    const pick = pickMdbSourceAcross('20251001', [full, surface]);
    expect(pick.source).toMatchObject({ kind: 'url', url: 'https://mdb/732/a.zip' });
    expect(pick.candidates).toEqual(['https://mdb/732/a.zip', 'https://mdb/2253/a.zip']);
  });
  it('falls to the next id when the first has nothing in force', () => {
    const pick = pickMdbSourceAcross('20240101', [full, { id: 'mdb-2253', feeds: [feed('https://mdb/2253/old.zip', '20231201', '20240301', '20231205')] }]);
    expect(pick.source).toMatchObject({ url: 'https://mdb/2253/old.zip' });
  });
  it('gives every id its reason when none is in force', () => {
    const pick = pickMdbSourceAcross('20200101', [full, surface]);
    expect(pick.source).toBeNull();
    expect(pick.reason).toContain('mdb-732');
    expect(pick.reason).toContain('mdb-2253');
  });
});

describe('route coverage guard', () => {
  it('reads History route keys from routes.txt (short name, then route_id, then long name)', async () => {
    const keys = await zipHistoryRouteKeys(await zipWithRoutes('1,1,Yonge-University\n510,510,Spadina\nX9,,Express\nL1,,'));
    expect(keys).toEqual(new Set(['1', '510', 'X9', 'L1']));
  });
  it('a surface-only zip lacks the subway routes a period has', async () => {
    const surfaceOnly = await zipHistoryRouteKeys(await zipWithRoutes('504,504,King\n510,510,Spadina'));
    expect(missingPeriodRoutes(['1', '2', '504', '510'], surfaceOnly!)).toEqual(['1', '2']);
  });
  it('a full zip covers the period', async () => {
    const full = await zipHistoryRouteKeys(await zipWithRoutes('1,1,Line 1\n2,2,Line 2\n504,504,King\n510,510,Spadina'));
    expect(missingPeriodRoutes(['1', '2', '504', '510'], full!)).toEqual([]);
  });
  it("a period's supplemental-feed routes aren't required of the main zip; a period with no routes requires none", () => {
    expect(periodMainRoutes({ routes: { A: {}, R1: {} }, supplementalRoutes: { 'https://rail/feed.zip': ['R1'] } })).toEqual(['A']);
    expect(periodMainRoutes({ routes: {} })).toEqual([]);
  });
});
