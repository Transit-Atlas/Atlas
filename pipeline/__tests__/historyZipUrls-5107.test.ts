import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { configZipSource } from '../history-v2-fetch-pinned';

// CIV-5107: a period's zip may be named in the agency config (historyZipUrls) when no archive or Mobility Database
// dataset holds it (TTC 2015-2020, public OpenMobilityData copies). The fetch reads it after our archive and before the
// Mobility Database, and checks the zip's calendar covers refDate.

describe('configZipSource (CIV-5107)', () => {
  const urls = { '20151121': 'https://openmobilitydata-data.s3.us-west-1.amazonaws.com/public/feeds/ttc/33/20151003/gtfs.zip' };
  it('names the zip the config gives for the period', () => {
    expect(configZipSource('20151121', urls)).toEqual({ source: { kind: 'url', url: urls['20151121'], why: expect.stringContaining('historyZipUrls') }, candidates: [urls['20151121']] });
  });
  it('gives nothing for another period, no map, or a non-https URL', () => {
    expect(configZipSource('20161119', urls).source).toBeNull();
    expect(configZipSource('20151121', undefined).source).toBeNull();
    expect(configZipSource('20151121', { '20151121': 'http://example.com/a.zip' }).source).toBeNull();
  });
});

describe('agency configs: History source fields are well formed (CIV-5107)', () => {
  const dir = resolve(import.meta.dirname, '../../config/agencies');
  const configs = readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json')
    .map(f => ({ f, a: JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as { historyMdbFeedIds?: unknown; historyZipUrls?: unknown } }));
  it('historyMdbFeedIds lists distinct mdb-N ids', () => {
    for (const { f, a } of configs) {
      if (a.historyMdbFeedIds === undefined) continue;
      const ids = a.historyMdbFeedIds as string[];
      expect(Array.isArray(ids) && ids.length > 0 && ids.every(id => /^mdb-\d+$/.test(id)) && new Set(ids).size === ids.length, f).toBe(true);
    }
  });
  it('historyZipUrls maps period keys to https zip URLs', () => {
    for (const { f, a } of configs) {
      if (a.historyZipUrls === undefined) continue;
      for (const [k, u] of Object.entries(a.historyZipUrls as Record<string, string>)) expect(/^\d{8}$/.test(k) && /^https:\/\/\S+\.zip$/.test(u), `${f} ${k}`).toBe(true);
    }
  });
  it('TTC names its six OpenMobilityData years', () => {
    const ttc = configs.find(c => c.f === 'ttc.json')!.a.historyZipUrls as Record<string, string>;
    expect(Object.keys(ttc)).toEqual(['20151121', '20161119', '20171125', '20181117', '20191123', '20201121']);
  });
});
