import { describe, expect, it, vi } from 'vitest';
import { reprocessArchivePick } from '../archivePick';

vi.mock('../feedDates.js', () => ({ peekFeedDates: async () => ({ feedStart: '20260101', feedExpiry: '20270101', feedVersion: null, feedInfoEnd: null }) }));

describe('a rebuild downloads the zip it picks once (CIV-7818)', () => {
  it('the pick hands over the zip it read', async () => {
    const at = (d: string) => new Date(`${d}T12:00:00Z`), reads: string[] = [];
    const pick = await reprocessArchivePick(
      [{ key: 'gtfs/archive/x/20260601-a.zip', lastModified: at('2026-05-01') }, { key: 'gtfs/archive/x/20270101-b.zip', lastModified: at('2026-12-01') }],
      {}, '20261209', async key => { reads.push(key); return Buffer.from(key); });
    expect(pick).toMatchObject({ key: 'gtfs/archive/x/20270101-b.zip', body: Buffer.from('gtfs/archive/x/20270101-b.zip') });
    expect(reads).toEqual(['gtfs/archive/x/20270101-b.zip']);
  });
});
