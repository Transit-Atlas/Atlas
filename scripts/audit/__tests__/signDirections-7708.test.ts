import { describe, expect, it } from 'vitest';
import miway from '../../../config/agencies/miway.json';
import miwaySigns from '../../../shared/__tests__/fixtures/miway-signs-7708.json';
import { signDirection, signDirectionPair } from '../../../shared/signDirection';
import { mostSigned, signMismatches, signsByRoute, unsignedRoutes, type SignedRoutes } from '../check-sign-directions';

// CIV-7708 (Strategy, 2026-12-27): MiWay's routes are named as its buses are signed. The signs are from its published
// timetable of December 2026; the daily feed check compares the list with the current one.
describe("direction names from the buses' signs (CIV-7708)", () => {
  it.each([
    ['10 N Bristol To Meadowvale', '10', 'Northbound'], ['45A S Winston Churchill', '45', 'Southbound'], ['14S Dundas', '14', 'Southbound'],
    ['South - 31 Greenwood', '31', 'Southbound'], ['Northbound to Finch', '7', 'Northbound'], ['EB Downtown', '7', 'Eastbound'],
    // A place's name gives no direction.
    ['Kirby Plaza - West', '105', null], ['110 University', '10', null], ['Sheppard West', '84', null], ['', '1', null],
  ])('"%s" on route %s gives %s', (sign, route, word) => {
    expect(signDirection(sign, route)).toBe(word);
  });

  it("can't tell a place that starts with a compass word (MARTA 81), so agencies are listed one by one", () => {
    expect(signDirection('West End Stn', '81')).toBe('Westbound');
  });

  it('reads a full word at the end only for a list that says so (Brampton, Guelph)', () => {
    for (const [sign, route, word] of [['2 MAIN NORTH', '2', 'Northbound'], ['3A MCLAUGHLIN SB-FCCC', '3A', 'Southbound'], ['99 Direct North GCS', '99', 'Northbound']]) {
      expect(signDirection(sign, route)).toBeNull();
      expect(signDirection(sign, route, true)).toBe(word);
    }
    expect(signDirection('North York to South Station', '5', false)).toBe('Northbound');
    expect(signDirection('5 West Mall North', '5', true)).toBeNull();
  });

  it('gives a pair only where every sign each way agrees and the two are opposites', () => {
    expect(signDirectionPair({ 0: ['10 N A', '10 N B'], 1: ['10 S A'] }, '10')).toEqual({ 0: 'Northbound', 1: 'Southbound' });
    expect(signDirectionPair({ 0: ['10 N A', 'Depot'], 1: ['10 S A'] }, '10')).toBeNull();
    expect(signDirectionPair({ 0: ['10 N A'], 1: ['10 E A'] }, '10')).toBeNull();
    expect(signDirectionPair({ 0: ['10 N A'], 1: [] }, '10')).toBeNull();
  });

  it("MiWay's whole list matches its signs, and every listed route has signs to match", () => {
    expect(Object.keys(miwaySigns)).toEqual(Object.keys(miway.directionLabels));
    const signed = Object.fromEntries(Object.entries(miwaySigns).map(([route, signs]) => [route, signDirectionPair(signs, route)])) as SignedRoutes;
    expect(signMismatches(miway.directionLabels, signed)).toEqual([]);
  });

  it('names a route whose signs turned round or lost their letters, and says which have none', () => {
    const labels = { 10: { 0: 'Northbound', 1: 'Southbound' } };
    expect(signMismatches(labels, { 10: { 0: 'Southbound', 1: 'Northbound' } })).toEqual(['10: listed as Northbound and Southbound, signed Southbound and Northbound']);
    expect(signMismatches(labels, { 10: { 0: null, 1: 'Southbound' } })[0]).toContain('with no direction');
    // No signs at all (Calgary 720): said, and the listed name stays.
    expect(signMismatches(labels, {})).toEqual([]);
    expect(unsignedRoutes(labels, {})).toEqual(['10']);
  });

  it('goes by most trips (Brampton 57, where 13 Saturday trips south are signed north)', () => {
    const trips = [...Array(44).fill([0, 0]), ...Array(80).fill([0, 1]), ...Array(13).fill([0, 0])];
    const t = { routes: [['57', '57']] as [string, string][], headsigns: ['57 CHAROLAIS NORTH', '57 CHAROLAIS SOUTH'], trips: trips as never, tripDirections: trips.map((_, i) => (i < 44 ? 0 : 1)) };
    expect(mostSigned(t, true)).toEqual({ 57: { 0: 'Northbound', 1: 'Southbound' } });
  });

  it("reads each route's signs both ways from a timetable file", () => {
    expect(signsByRoute({ routes: [['a', '10']], headsigns: ['10 N A', '10 S B'], trips: [[0, 0], [0, 1], [0, 0]] as never, tripDirections: [0, 1, 0] }))
      .toEqual({ 10: { 0: ['10 N A'], 1: ['10 S B'] } });
  });
});
