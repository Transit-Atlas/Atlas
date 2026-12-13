import { describe, expect, it } from 'vitest';
import { reprocessArchivePick } from '../archivePick';

// CIV-4870: the one archive pick reprocess and restore share (archivePick.ts).
describe('archive picks (CIV-4870)', () => {
  const at = (d: string) => new Date(`${d}T12:00:00Z`);
  it('reprocess: no archive is null, one zip is that zip', async () => {
    const none = async () => null;
    expect(await reprocessArchivePick([], {}, '20261209', none)).toBeNull();
    expect(await reprocessArchivePick([{ key: 'gtfs/archive/x/20270101-a.zip', lastModified: at('2026-12-01') }], {}, '20261209', none))
      .toEqual({ key: 'gtfs/archive/x/20270101-a.zip', reason: 'only archived zip', uploaded: '20261201' });
  });
});
