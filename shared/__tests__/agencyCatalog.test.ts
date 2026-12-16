import { describe, expect, it } from 'vitest';
import { buildAgencyCatalog } from '../agencyCatalog';

describe('buildAgencyCatalog', () => {
  it('keeps only agencies visible in the requested mode', () => {
    const catalog = buildAgencyCatalog([
      { slug: 'public', name: 'Public', center: [1, 2] },
      { slug: 'beta', name: 'Beta', center: [1, 2], shows: 'preview' },
      { slug: 'staged', name: 'Staged', center: [1, 2], staged: true },
    ], 'beta');

    expect(catalog).toMatchObject({ mode: 'beta', agencyCount: 2 });
    expect(catalog.agencies.map(a => a.slug)).toEqual(['public', 'beta']);
  });

  it('counts a parent agency once, with the shared agencyCount (CIV-5843)', () => {
    const catalog = buildAgencyCatalog([
      { slug: 'nyct-subway', name: 'Subway', center: [1, 2], parentAgency: 'mta-new-york' },
      { slug: 'nyct-bus', name: 'Bus', center: [1, 2], parentAgency: 'mta-new-york' },
      { slug: 'ttc', name: 'TTC', center: [1, 2] },
    ], 'public');

    expect(catalog.agencies).toHaveLength(3);
    expect(catalog.agencyCount).toBe(2);
  });

  it('carries what the app reads and none of the pipeline\'s settings or refresh records (CIV-6129)', () => {
    const read = { slug: 'ttc', name: 'TTC', center: [1, 2], region: 'Ontario', lastFeedExpiry: '20270101', directionLabels: { 1: { 0: 'North' } }, onDemandOnly: true };
    const [agency] = buildAgencyCatalog([
      { ...read, lastFeedSourceUrl: 'https://source.example/feed.zip', lastRawArchiveKey: 'raw/ttc.zip', feedRefreshError: 'boom', modeOverrides: [{ routeShortName: '1' }], aSettingAddedLater: 1 },
    ], 'public').agencies;
    expect(agency).toEqual(read);
  });

  it('omits pipeline-only feed source fields', () => {
    const catalog = buildAgencyCatalog([
      { slug: 'ttc', name: 'TTC', center: [1, 2], feedUrl: 'https://private.example/feed.zip', mdbFeedUrl: 'https://private.example/mdb.zip', supplementalFeedUrls: ['https://private.example/extra.zip'] },
    ], 'public');

    expect(catalog.agencies[0]).not.toHaveProperty('feedUrl');
    expect(catalog.agencies[0]).not.toHaveProperty('mdbFeedUrl');
    expect(catalog.agencies[0]).not.toHaveProperty('supplementalFeedUrls');
  });
});
