/**
 * CIV-6317: Chandler Flex's card said service "ends in this zone after January 3, 2027", when the larger January 4 area
 * takes over all of it. A zone's last day is said only when service there really stops.
 */
import { describe, expect, it } from 'vitest';
import { buildOnDemandRelease } from '../onDemandExport';
import { onDemandZonesInEffect, resolveOnDemandZone, type OnDemandServiceDetails } from '../../onDemandAvailability';

const TODAY = '2026-12-16';
const release = buildOnDemandRelease('beta', 't', undefined, undefined, new Date(`${TODAY}T18:00:00Z`));
const raw = (slug: string) => {
  const g = release.geometries.find(x => x.slug === slug)!;
  return { ...(release.index.services.find(s => s.slug === slug)!.area as object), features: g.features, ...(g.stopFeatures ? { stopFeatures: g.stopFeatures } : {}) } as unknown as OnDemandServiceDetails;
};
const inEffect = (slug: string) => onDemandZonesInEffect(raw(slug), TODAY);

const box = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const service = (next: object, nextShape: object, other: object = {}) => onDemandZonesInEffect({
  serviceName: 'Flex',
  features: [{ properties: { areaName: 'Now' }, geometry: box(-80, 43, -79.95, 43.05) }, { properties: { areaName: 'Next' }, geometry: nextShape }],
  zoneMetadata: { Now: { validUntil: '2027-01-03', ...other }, Next: next },
} as unknown as OnDemandServiceDetails, TODAY);
const lastDay = (s: OnDemandServiceDetails) => resolveOnDemandZone(s, 'Now').lastDay;

describe('a zone’s last day when a later zone takes over', () => {
  // CIV-7424: the City hasn't confirmed the larger 2027 area's first day, so the data keeps it hidden and today's area has no last day.
  it('Chandler Flex: today’s area alone, with no last day, before and after January 4', () => {
    for (const day of [TODAY, '2027-01-03', '2027-01-04', '2027-02-01']) {
      const s = onDemandZonesInEffect(raw('chandler-flex'), day);
      expect(s.features.map(f => (f.properties as { areaName: string }).areaName), day).toEqual(['Southwest Chandler']);
      expect(Object.keys(s.zoneMetadata ?? {}), day).toEqual(['Southwest Chandler']);
      const zone = resolveOnDemandZone(s, 'Southwest Chandler');
      expect([zone.validUntil, zone.lastDay], day).toEqual([undefined, undefined]);
    }
  });
  it('Rochester’s zones really end, so each keeps its last day', () => {
    const s = inEffect('rgrta');
    const ends = Object.entries(s.zoneMetadata ?? {}).filter(([, z]) => z.validUntil);
    expect(ends).toHaveLength(7);
    for (const [name, z] of ends) expect(resolveOnDemandZone(s, name).lastDay, name).toBe(z.validUntil);
  });
  it('no published zone is taken over by a later one today', () => {
    const changed = release.geometries.flatMap(({ slug }) => Object.entries(inEffect(slug).zoneMetadata ?? {}).filter(([, z]) => z.takenOver).map(([name]) => `${slug}: ${name}`));
    expect(changed).toEqual([]);
  });
  const bigger = box(-80.01, 42.99, -79.94, 43.06);
  it('needs the whole zone covered, with no day between, by the same service', () => {
    expect(lastDay(service({ validFrom: '2027-01-04' }, bigger))).toBeUndefined();
    expect(lastDay(service({ validFrom: '2027-01-05' }, bigger))).toBe('2027-01-03');
    expect(lastDay(service({ validFrom: '2027-01-04' }, box(-80, 43, -79.955, 43.05)))).toBe('2027-01-03');
    expect(lastDay(service({ validFrom: '2027-01-04', serviceName: 'Another' }, bigger))).toBe('2027-01-03');
    expect(lastDay(service({}, bigger))).toBe('2027-01-03');
  });
  it('a few metres’ difference along a shared edge isn’t a part left out', () => {
    expect(lastDay(service({ validFrom: '2027-01-04' }, box(-80, 43, -79.9501, 43.05)))).toBeUndefined();
  });
});
