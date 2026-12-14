import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapCentre, studioAgencyAtMap, studioAgencyInView } from '../studioAgency';

type Box = [number, number, number, number];
// The catalog's own areas and centres (coarse boxes around each centre), 2026-11-21.
const agencies = [
  { slug: 'guelph', bbox: [43.14, -80.75, 43.94, -79.75] as Box, center: [43.5316, -80.2427] as [number, number] },
  { slug: 'hamilton', bbox: [42.86, -80.37, 43.66, -79.37] as Box, center: [43.2557, -79.8711] as [number, number] },
  { slug: 'ttc', bbox: [43.25, -79.88, 44.05, -78.88] as Box, center: [43.7187, -79.4077] as [number, number] },
  { slug: 'yrt', bbox: [43.48, -79.94, 44.28, -78.94] as Box, center: [43.8828, -79.4403] as [number, number] },
  { slug: 'kingston', bbox: [43.83, -76.99, 44.63, -75.99] as Box, center: [44.2312, -76.486] as [number, number] },
];
const listed = new Set(['guelph', 'hamilton', 'ttc', 'yrt', 'kingston']);

describe('Studio opens on the agency the map is on (#1660)', () => {
  it('opens Hamilton for a map on Hamilton, though Guelph\'s box holds that centre too', () => {
    expect(studioAgencyInView('?lat=43.237&lon=-79.824&z=12.03', agencies, listed)).toBe('hamilton');
  });
  it('opens TTC for a map on Toronto, not YRT', () => {
    expect(studioAgencyInView('?lat=43.64&lon=-79.48&z=11', agencies, listed)).toBe('ttc');
  });
  it('opens Guelph for a map on Guelph', () => {
    expect(studioAgencyInView('?lat=43.5316&lon=-80.2427&z=12', agencies, listed)).toBe('guelph');
  });
  it('gives none with no map centre, outside every area, or for an agency no Studio page lists', () => {
    expect(studioAgencyInView('', agencies, listed)).toBeNull();
    expect(studioAgencyInView('?lat=45.4&lon=-75.7', agencies, listed)).toBeNull();
    expect(studioAgencyInView('?lat=43.237&lon=-79.824', agencies, new Set(['kingston']))).toBeNull();
  });
});

// CIV-4420 (#2268): Ryan, in Studio over Calgary, opened Live and the map jumped to Newmarket; Fleet said "loading yrt".
// Calgary has no Live or Fleet page, so the in-view check found nothing and the remembered YRT won.
describe('Studio opens on the agency the map is on, listed or not (CIV-4420)', () => {
  const withCalgary = [...agencies, { slug: 'calgary', bbox: [50.64, -114.47, 51.44, -113.67] as Box, center: [51.0447, -114.0719] as [number, number] }];
  it('opens Calgary for a map on Calgary, never YRT, though no Studio page lists Calgary', () => {
    expect(studioAgencyAtMap('?lat=51.045&lon=-114.06&z=11', withCalgary, listed)).toBe('calgary');
  });
  it('still prefers a listed agency where the map is on one (Toronto opens TTC)', () => {
    const goNearer = [...withCalgary, { slug: 'go', bbox: [43.0, -80.5, 44.5, -78.5] as Box, center: [43.645, -79.38] as [number, number] }];
    expect(studioAgencyAtMap('?lat=43.645&lon=-79.38&z=11', goNearer, listed)).toBe('ttc');
  });
  it('gives none with no map centre or outside every area, so the remembered agency applies', () => {
    expect(studioAgencyAtMap('', withCalgary, listed)).toBeNull();
    expect(studioAgencyAtMap('?lat=10&lon=10', withCalgary, listed)).toBeNull();
  });
});

describe('with no position in the address, Studio reads the view the map opens on (CIV-5715)', () => {
  const brampton = { slug: 'brampton', bbox: [43.52, -79.87, 43.9, -79.52] as Box, center: [43.7315, -79.7624] as [number, number] };
  const withBrampton = [...agencies, brampton];
  const savedOver = (lat: number, lon: number) => ({ getItem: (k: string) => (k === 'atlas_view' ? JSON.stringify({ lat, lon, zoom: 8.9 }) : null) });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a saved view near Milton opens Brampton, not the remembered agency (Ryan: "is there any reason for this specific viewpoint?")', () => {
    vi.stubGlobal('localStorage', savedOver(43.55, -79.8));
    expect(studioAgencyAtMap('', withBrampton, new Set([...listed, 'brampton']))).toBe('brampton');
  });
  it('the address still wins over the saved view', () => {
    vi.stubGlobal('localStorage', savedOver(43.55, -79.8));
    expect(studioAgencyInView('?lat=43.237&lon=-79.824&z=12', withBrampton, new Set([...listed, 'brampton']))).toBe('hamilton');
  });
  it('no address view and none saved (a first visit) gives none, so the remembered agency opens', () => {
    expect(mapCentre('', null)).toBeNull();
    expect(mapCentre('?lat=43.5&lon=-79.8', null)).toEqual({ lat: 43.5, lon: -79.8 });
    expect(mapCentre('', { lat: 43.55, lon: -79.8 })).toEqual({ lat: 43.55, lon: -79.8 });
  });
});
