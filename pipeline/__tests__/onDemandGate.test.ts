import { describe, expect, it } from 'vitest';
import { evaluateOnDemandRelease, heldBack, type OnDemandSnapshot } from '../onDemandGate';
import type { OnDemandGeometry, OnDemandIndexEntry } from '../../shared/onDemandData';
import { buildOnDemandRelease } from '../../shared/onDemand/onDemandExport';

const NOW = new Date('2026-10-11T00:00:00Z');
const square = (id: string, size = 0.1): GeoJSON.Feature<GeoJSON.Polygon> => ({
  type: 'Feature', id, properties: {},
  geometry: { type: 'Polygon', coordinates: [[[-79, 43], [-79 + size, 43], [-79 + size, 43 + size], [-79, 43 + size], [-79, 43]]] },
});

function snapshot(entries: Partial<OnDemandIndexEntry>[], geometries: OnDemandGeometry[]): OnDemandSnapshot {
  const services = entries.map(e => ({
    slug: 'test', public: false, bbox: [43, -79, 43.1, -78.9], geometryKey: `agencies/${e.slug ?? 'test'}.json`,
    ...e,
    area: { sourceUrl: 'https://x', sourceLabel: 'Test', sourceRetrievedAt: '2026-10-01', serviceName: 'Test On-Demand', availability: { Weekday: [] }, ...(e.area ?? {}) },
  })) as OnDemandIndexEntry[];
  return { index: { schemaVersion: 1, version: 'v', generatedAt: '', services }, geometries: new Map(geometries.map(g => [g.slug, g])) };
}

const NONE = new Set<string>();
const flags = (s: OnDemandSnapshot, live: OnDemandSnapshot | null = null, audience: 'beta' | 'public' = 'beta', promoted: ReadonlySet<string> = NONE) =>
  evaluateOnDemandRelease(s, live, { audience, promoted, now: NOW }).map(f => `${f.severity}:${f.flag}`);

describe('on-demand zone gate (CIV-50)', () => {
  it('passes every service Atlas ships today with no red flag', () => {
    const release = buildOnDemandRelease('beta');
    const findings = evaluateOnDemandRelease(
      { index: release.index, geometries: new Map(release.geometries.map(g => [g.slug, g])) }, null, { audience: 'beta', promoted: NONE, now: NOW });
    expect(findings.filter(f => f.severity === 'red')).toEqual([]);
  });

  it('blocks an open ring', () => {
    const open = square('z');
    (open.geometry.coordinates[0] as number[][]).pop();
    expect(flags(snapshot([{}], [{ slug: 'test', features: [open] }]))).toContain('red:invalid');
  });

  it('blocks a service that reads as eligibility-only', () => {
    expect(flags(snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', serviceName: 'ADA Paratransit' } }], [{ slug: 'test', features: [square('z')] }])))
      .toContain('red:paratransit');
  });

  it('blocks a service that was never promoted, even when its entry claims to be public', () => {
    // A real leak: the entry says public, but the promoted list doesn't name it.
    const leaked = snapshot([{ public: true }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(leaked, null, 'public')).toContain('red:leak');
    expect(flags(leaked, null, 'public', new Set(['test']))).not.toContain('red:leak');
  });

  it('blocks a promoted service whose entry is still marked beta-only', () => {
    expect(flags(snapshot([{}], [{ slug: 'test', features: [square('z')] }]), null, 'beta', new Set(['test']))).toContain('red:leak');
  });

  it('reads Ada County as a place, not ADA paratransit', () => {
    const ada = snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'Ada County Highway District map', serviceName: 'Ada County On-Demand', sourceRetrievedAt: '2026-10-01', availability: {} } }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(ada)).not.toContain('red:paratransit');
  });

  it('catches eligibility rules in rider-facing fields, not only names', () => {
    for (const tripRules of ['Riders must be registered for specialized transit.', 'For seniors and persons with disabilities.', 'Wheel-Trans customers only.']) {
      const s = snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: {}, tripRules } }], [{ slug: 'test', features: [square('z')] }]);
      expect(flags(s), tripRules).toContain('red:paratransit');
    }
  });

  it('blocks a who-may-ride rule on the service or a zone (CIV-5097)', () => {
    const base = { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: {} };
    const onService = snapshot([{ area: { ...base, eligibility: 'Riders must be 12 or older to ride alone.' } }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(onService)).toContain('red:rider-rule');
    const onZone = snapshot([{ area: { ...base, zoneMetadata: { z: { eligibility: 'Children under 5 ride with an adult.' } } } }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(onZone)).toContain('red:rider-rule');
    expect(flags(snapshot([{ area: base }], [{ slug: 'test', features: [square('z')] }]))).not.toContain('red:rider-rule');
  });

  it('blocks dropped zones, a shrunken area, lost hours and a removed service', () => {
    const live = snapshot([{}, { slug: 'gone' }], [
      { slug: 'test', features: [square('a'), square('b')] },
      { slug: 'gone', features: [square('c')] },
    ]);
    expect(flags(snapshot([{}], [{ slug: 'test', features: [square('a')] }]), live)).toEqual(expect.arrayContaining(['red:zone-drop']));
    const shrunk = snapshot([{}], [{ slug: 'test', features: [square('a', 0.05), square('b', 0.05)] }]);
    expect(flags(shrunk, live)).toContain('red:zone-drop');
    const noHours = snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: undefined } }], [{ slug: 'test', features: [square('a'), square('b')] }]);
    expect(flags(noHours, snapshot([{}], [{ slug: 'test', features: [square('a'), square('b')] }]))).toContain('red:hours-lost');
    expect(evaluateOnDemandRelease(snapshot([{}], [{ slug: 'test', features: [square('a'), square('b')] }]), live, { audience: 'beta', promoted: NONE, now: NOW })
      .some(f => f.slug === 'gone' && f.flag === 'zone-drop')).toBe(true);
  });

  it('warns on a source checked over 180 days ago and blocks over a year', () => {
    const at = (date: string) => flags(snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: date, availability: {} } }], [{ slug: 'test', features: [square('z')] }]));
    expect(at('2026-03-01')).toContain('yellow:stale-source');
    expect(at('2025-09-01')).toContain('red:stale-source');
  });

  it('lets ordinary booking text about accessible vehicles through, but not an "accessible" service name', () => {
    const vans = snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: {}, bookingInfo: 'All trips use wheelchair-accessible vans. Mobility devices welcome.' } }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(vans)).not.toContain('red:paratransit');
    const named = snapshot([{ area: { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: {}, serviceName: 'Accessible Transit Service' } }], [{ slug: 'test', features: [square('z')] }]);
    expect(flags(named)).toContain('red:paratransit');
  });

  it('blocks a temporary zone past its end date', () => {
    const area = { sourceUrl: 'x', sourceLabel: 'x', sourceRetrievedAt: '2026-10-01', availability: {}, zoneMetadata: { Glenora: { validUntil: '2026-09-30' } } };
    expect(flags(snapshot([{ area }], [{ slug: 'test', features: [square('z')] }]))).toContain('red:expired-zone');
    const later = { ...area, zoneMetadata: { Glenora: { validUntil: '2026-12-31' } } };
    expect(flags(snapshot([{ area: later }], [{ slug: 'test', features: [square('z')] }]))).not.toContain('red:expired-zone');
  });

  it('reads end dates in the agency\'s own time zone, from its config (CyRide, America/Chicago)', () => {
    const release = buildOnDemandRelease('beta', 't', undefined, undefined, new Date('2027-05-09T12:00:00Z'));
    const live = { index: release.index, geometries: new Map(release.geometries.map(g => [g.slug, g])) };
    // 2027-05-10 03:00 UTC is still May 9 in Ames: Moonlight Express hasn't ended, so no flag.
    const atNight = evaluateOnDemandRelease(live, null, { audience: 'beta', promoted: NONE, now: new Date('2027-05-10T03:00:00Z') });
    expect(atNight.filter(f => f.slug === 'cyride' && f.flag === 'expired-zone')).toEqual([]);
    // A day later the build drops it, and the gate doesn't call the live zone a drop.
    const next = buildOnDemandRelease('beta', 't', undefined, undefined, new Date('2027-05-10T12:00:00Z'));
    const after = evaluateOnDemandRelease({ index: next.index, geometries: new Map(next.geometries.map(g => [g.slug, g])) }, live,
      { audience: 'beta', promoted: NONE, now: new Date('2027-05-10T12:00:00Z') });
    expect(after.filter(f => f.slug === 'cyride' && f.severity === 'red')).toEqual([]);
  });

  it('CIV-7424: the ordinary publish takes Chandler Flex\'s hold over the live January 4 switch; dropping the larger area would be held back', () => {
    const at = new Date('2026-12-30T12:00:00Z');
    const release = buildOnDemandRelease('beta', 't', undefined, undefined, at);
    const only = (edit: (zones: Record<string, object>) => Record<string, object>, keep = 2): OnDemandSnapshot => {
      const entry = release.index.services.find(s => s.slug === 'chandler-flex')!;
      const area = entry.area as unknown as { zoneMetadata: Record<string, object> };
      const g = release.geometries.find(x => x.slug === 'chandler-flex')!;
      return { index: { ...release.index, services: [{ ...entry, area: { ...area, zoneMetadata: edit(area.zoneMetadata) } } as unknown as OnDemandIndexEntry] }, geometries: new Map([[g.slug, { ...g, features: g.features.slice(0, keep) }]]) };
    };
    const [now, later] = ['Southwest Chandler', 'Southwest Chandler, 2027 area'];
    const live = only(z => ({ [now]: { ...z[now], validUntil: '2027-01-03' }, [later]: { ...z[later], validFrom: '2027-01-04' } }));
    const held = (next: OnDemandSnapshot) => heldBack(evaluateOnDemandRelease(next, live, { audience: 'beta', promoted: NONE, now: at }));
    expect(held(only(z => z))).toEqual(new Set());
    expect(held(only(z => ({ [now]: z[now] }), 1))).toEqual(new Set(['chandler-flex']));
  });

  it('blocks a zone outline that crosses itself', () => {
    const bowtie: GeoJSON.Feature<GeoJSON.Polygon> = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-79, 43], [-78.9, 43.1], [-78.9, 43], [-79, 43.1], [-79, 43]]] } };
    expect(flags(snapshot([{}], [{ slug: 'test', features: [bowtie] }]))).toContain('red:invalid');
  });

  it('lets a reviewed flag through only for the named service and flag', () => {
    const findings = evaluateOnDemandRelease(snapshot([{}], [{ slug: 'test', features: [square('z')] }]), null, { audience: 'public', promoted: NONE, now: NOW });
    expect(heldBack(findings)).toEqual(new Set(['test']));
    expect(heldBack(findings, new Set(['test:leak']))).toEqual(new Set());
    expect(heldBack(findings, new Set(['other:leak']))).toEqual(new Set(['test']));
  });
});
