import { describe, expect, it } from 'vitest';
import miway from '../../../config/agencies/miway.json';
import miwaySigns from '../../../shared/__tests__/fixtures/miway-signs-7708.json';
import { signDirection, signDirectionPair } from '../../../shared/signDirection';
import { signMismatches, signsByRoute, type SignsByRoute } from '../check-sign-directions';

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

  it('gives a pair only where every sign each way agrees and the two are opposites', () => {
    expect(signDirectionPair({ 0: ['10 N A', '10 N B'], 1: ['10 S A'] }, '10')).toEqual({ 0: 'Northbound', 1: 'Southbound' });
    expect(signDirectionPair({ 0: ['10 N A', 'Depot'], 1: ['10 S A'] }, '10')).toBeNull();
    expect(signDirectionPair({ 0: ['10 N A'], 1: ['10 E A'] }, '10')).toBeNull();
    expect(signDirectionPair({ 0: ['10 N A'], 1: [] }, '10')).toBeNull();
  });

  it("MiWay's whole list matches its signs, and every listed route has signs to match", () => {
    expect(Object.keys(miwaySigns)).toEqual(Object.keys(miway.directionLabels));
    expect(signMismatches(miway.directionLabels, miwaySigns as SignsByRoute)).toEqual([]);
  });

  it('names a route whose signs turned round, lost their letters or left the timetable', () => {
    const labels = { 10: { 0: 'Northbound', 1: 'Southbound' } };
    expect(signMismatches(labels, { 10: { 0: ['10 S A'], 1: ['10 N B'] } })).toEqual(['10: listed as Northbound and Southbound, signed Southbound and Northbound']);
    expect(signMismatches(labels, { 10: { 0: ['A'], 1: ['10 S B'] } })[0]).toContain('no longer give one direction');
    expect(signMismatches(labels, {})[0]).toContain('no such route');
  });

  it("reads each route's signs both ways from a timetable file", () => {
    expect(signsByRoute({ routes: [['a', '10']], headsigns: ['10 N A', '10 S B'], trips: [[0, 0], [0, 1], [0, 0]] as never, tripDirections: [0, 1, 0] }))
      .toEqual({ 10: { 0: ['10 N A'], 1: ['10 S B'] } });
  });
});
