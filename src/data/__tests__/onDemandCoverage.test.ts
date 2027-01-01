import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ON_DEMAND_NOT_MAPPED, ON_DEMAND_PARTLY_MAPPED, onDemandCoverageNote } from '../../../shared/onDemandCoverage';
import type { OnDemandAvailability } from '../../../shared/onDemandAvailability';
import { DAY_TYPES } from '../../../shared/rules/days';
import { ATTACHED_ON_DEMAND_SERVICES, STANDALONE_ON_DEMAND_AGENCIES } from '../../../shared/onDemand/onDemandRegistry';
import { loadOnDemandSources } from '../../../shared/onDemand/onDemandSources';

// Every slug with a drawn zone, standalone agencies included (App.tsx attaches the rest).
// CIV-4918: read from the registry itself, not a hand list (the hand list missed RTD FlexRide).
const MAPPED_SLUGS = [
  ...Object.keys(ATTACHED_ON_DEMAND_SERVICES),
  ...STANDALONE_ON_DEMAND_AGENCIES.map(agency => agency.slug),
  // Services kept as source JSON (config/on-demand).
  ...loadOnDemandSources().map(source => source.slug),
];

describe('on-demand coverage notes (CIV-23)', () => {
  it('holds no agency page link: for on-demand service that page is the booking page (CIV-1784, CIV-4918)', () => {
    for (const [slug, entry] of Object.entries(ON_DEMAND_NOT_MAPPED)) expect(Object.keys(entry), slug).toEqual(['serviceName']);
  });

  it('never lists a mapped agency as "not mapped yet"', () => {
    for (const slug of MAPPED_SLUGS) expect(ON_DEMAND_NOT_MAPPED[slug], slug).toBeUndefined();
  });

  it('only marks mapped agencies as partly mapped', () => {
    for (const slug of Object.keys(ON_DEMAND_PARTLY_MAPPED)) expect(MAPPED_SLUGS, slug).toContain(slug);
  });

  it('gives an unmapped agency with on-demand service a note and no zone', () => {
    const [slug, entry] = Object.entries(ON_DEMAND_NOT_MAPPED)[0] ?? ['test-agency', { serviceName: 'Test On-Demand' }];
    const note = onDemandCoverageNote({ slug });
    if (ON_DEMAND_NOT_MAPPED[slug]) expect(note).toEqual({ kind: 'not-mapped', ...entry });
  });

  it('suppresses the "not mapped" note once a zone is attached', () => {
    const slug = Object.keys(ON_DEMAND_NOT_MAPPED)[0];
    if (slug) expect(onDemandCoverageNote({ slug, onDemandServiceArea: {} })).toBeNull();
  });

  it('names the missing part for a partly mapped service', () => {
    expect(onDemandCoverageNote({ slug: 'uta', onDemandServiceArea: {} }, { uta: 'North Utah County' })).toEqual({ kind: 'partly-mapped', missing: 'North Utah County' });
  });

  it('lists only services confirmed open to the general public (CIV-1063)', () => {
    for (const slug of ['dart-first-state', 'squamish', 'kelowna']) expect(ON_DEMAND_NOT_MAPPED[slug], slug).toBeDefined();
    for (const slug of ['rts', 'dutchess', 'cornwall', 'sjsr', 'codiac', 'mcts', 'trimet', 'lavta', 'sportran']) expect(ON_DEMAND_NOT_MAPPED[slug], slug).toBeUndefined();
  });

  it('only names agencies Atlas has', () => {
    for (const slug of Object.keys(ON_DEMAND_NOT_MAPPED)) expect(existsSync(`config/agencies/${slug}.json`), slug).toBe(true);
  });

  it('says nothing for an agency with no on-demand service', () => {
    expect(onDemandCoverageNote({ slug: 'no-such-agency' })).toBeNull();
  });
});

// CIV-8115: a day left out of a zone's hours reads "Hours unavailable", even when the agency publishes them. A day with no service is an empty list.
describe('every zone with hours has all its days (CIV-8115)', () => {
  const services = [
    ...Object.entries(ATTACHED_ON_DEMAND_SERVICES),
    ...STANDALONE_ON_DEMAND_AGENCIES.map(agency => [agency.slug, agency.onDemandServiceArea] as const),
    ...loadOnDemandSources().map(source => [source.slug, source.area] as const),
  ];
  const missing = (slug: string, area: { availability?: OnDemandAvailability; zoneMetadata?: Record<string, { availability?: OnDemandAvailability }> } | undefined) =>
    [['whole service', area] as const, ...Object.entries(area?.zoneMetadata ?? {})].flatMap(([name, zone]) => {
      const hours = zone?.availability;
      // A service with only Friday hours on weekdays has its weekday said by that row (CyRide, #1440).
      return hours ? DAY_TYPES.filter(day => !hours[day] && !(day === 'Weekday' && hours.Friday)).map(day => `${slug} | ${name} | ${day}`) : [];
    });

  it('leaves no day out', () => {
    expect(services.flatMap(([slug, area]) => missing(slug, area))).toEqual([]);
  });

  it('notices a day that is left out, and takes an empty day as no service', () => {
    const hours = [{ startHour: 20, endHour: 30 }];
    expect(missing('x', { zoneMetadata: { A: { availability: { Weekday: hours, Saturday: hours } } } })).toEqual(['x | A | Sunday']);
    expect(missing('x', { zoneMetadata: { A: { availability: { Weekday: hours, Saturday: hours, Sunday: [] } } } })).toEqual([]);
  });

  it("gives Lawrence its Sunday, 8 AM to 6 PM, and COTA's Westerville its weekdays, 5:30 AM to 8 PM", () => {
    const hoursOf = (slug: string, zone: string) => loadOnDemandSources().find(source => source.slug === slug)?.area.zoneMetadata?.[zone]?.availability;
    expect(hoursOf('lawrence-ku', 'Lawrence')?.Sunday).toEqual([{ startHour: 8, endHour: 18 }]);
    expect(hoursOf('cota', 'Westerville')?.Weekday).toEqual([{ startHour: 5.5, endHour: 20 }]);
  });
});
