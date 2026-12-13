import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { mdbDatasetsAsArchive, pickMdbSource, zipServiceRange, type MdbDataset } from '../history-v2-fetch-pinned';

// CIV-5292: every Mobility Database dataset from 2016-2023 (the OpenMobilityData copies) states no service window, and
// History's fetch dropped them, so YRT, KCM, MARTA and TTC had no zip for those years. They are now dated by download,
// and the fetch checks each one's own calendar.

const ds = (id: string, downloaded: string, extra: Partial<MdbDataset> = {}): MdbDataset =>
  ({ id, downloaded_at: `${downloaded}T03:00:00Z`, hosted_url: `https://files.example/${id}.zip`, hash: id, ...extra });

describe('mdbDatasetsAsArchive (CIV-5292)', () => {
  const feeds = mdbDatasetsAsArchive([
    ds('a', '2016-09-04'),
    ds('b', '2017-10-10'),
    ds('c', '2024-09-02', { service_date_range_start: '2024-09-01', service_date_range_end: '2024-12-31' }),
    ds('d', '2025-01-05'),
  ]);

  it('keeps undated datasets, from their download to the day before the next download', () => {
    expect(feeds.map(f => [f.url.slice(-5), f.startDate, f.endDate, f.datedBy ?? null])).toEqual([
      ['a.zip', '20160904', '20171009', 'download'],
      ['b.zip', '20171010', '20240901', 'download'],
      ['c.zip', '20240901', '20241231', null],
      ['d.zip', '20250105', '20250105', 'download'],
    ]);
  });

  it('still drops a dataset with no file', () => {
    expect(mdbDatasetsAsArchive([ds('x', '2016-09-04', { hosted_url: '' })])).toEqual([]);
  });

  it('picks the dataset downloaded last before the reference date, with its neighbours as candidates', () => {
    const pick = pickMdbSource('20161015', feeds);
    expect(pick.source).toMatchObject({ kind: 'url', url: 'https://files.example/a.zip' });
    expect(pick.candidates).toEqual(['https://files.example/a.zip', 'https://files.example/b.zip', 'https://files.example/d.zip']);
  });

  it('a dataset with a stated window gets no neighbours', () => {
    expect(pickMdbSource('20241001', feeds).candidates).toEqual(['https://files.example/c.zip']);
  });
});

describe('zipServiceRange (CIV-5292)', () => {
  const zipOf = async (files: Record<string, string>) => {
    const zip = new JSZip();
    for (const [name, text] of Object.entries(files)) zip.file(name, text);
    return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
  };
  it('reads the first and last dates over calendar.txt and added calendar_dates', async () => {
    const buf = await zipOf({
      'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20160905,20161231\n',
      'calendar_dates.txt': '﻿service_id,date,exception_type\nX,20170102,1\nWK,20150101,2\n',
    });
    expect(await zipServiceRange(buf)).toEqual({ start: '20160905', end: '20170102' });
  });
  it('is null when neither file has a date', async () => {
    expect(await zipServiceRange(await zipOf({ 'routes.txt': 'route_id\n1\n' }))).toBeNull();
  });
});

describe('pickMdbSource prefers a stated window (CIV-5292)', () => {
  it('uses a dataset dated by download only when no stated window covers the date', () => {
    const feeds = mdbDatasetsAsArchive([
      ds('old', '2019-09-01', { service_date_range_start: '2019-09-01', service_date_range_end: '2019-12-31' }),
      ds('undated', '2019-10-01'),
    ]);
    expect(pickMdbSource('20191015', feeds).source).toMatchObject({ url: 'https://files.example/old.zip' });
    expect(pickMdbSource('20191015', feeds).candidates).toEqual(['https://files.example/old.zip']);
  });
});
