import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { noOwnBusProven, ownBusWords } from '../routeCardSetOffRows';

const row = (over: Partial<ShapeProperties>) => ({ headsign: "Tunney's Pasture", directionId: 1, day: 'Saturday', stopOrder: ['a', 'b', 'c'], ...over }) as unknown as ShapeProperties;
const said = (rows: ShapeProperties[], shared = false) => ownBusWords(rows[0], rows, shared, 'overnight', 'Irregular')?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? null;

// Strategy, 2026-12-26: the list of rows that say "No trips from ..." while one of their own buses leaves in that part of the day must be empty.
describe('CIV-7057: a row with a bus of its own never says "No trips"', () => {
  it('gives the trip where only the published starts hold it (OC Transpo 56, Saturday 2-6 AM)', () => {
    expect(said([row({ tripStarts: { patterns: [{ t: "TUNNEY'S PASTURE", n: { 5: 1 } }] } })])).toBe('1 trip from 5–6 AM');
  });
  it('says Irregular where the starts name the last stop differently from the row, or hold too few, or another row goes to the same one', () => {
    expect(said([row({ stopOwnDepartures: { a: { overnight: 2 } }, tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 2 } }] } } as Partial<ShapeProperties>)])).toBe('Irregular');
    expect(said([row({ stopOwnDepartures: { a: { overnight: 2 } }, tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 1 } }] } } as Partial<ShapeProperties>)])).toBe('Irregular');
    expect(said([row({ tripStarts: { patterns: [{ t: "Tunney's Pasture", n: { 5: 1 } }] } })], true)).toBe('Irregular');
  });
  it('counts a trip that runs alone on its pattern', () => {
    expect(said([row({ stopLoneDepartures: { b: [330] } } as Partial<ShapeProperties>)])).toBe('Irregular');
  });
  it('counts its own route only: 107B has none where the 107 runs to the same place (YRT, weekday late)', () => {
    const other = row({ routeId: '107', stopOwnDepartures: { a: { overnight: 5 } } } as Partial<ShapeProperties>);
    expect(ownBusWords(row({ routeId: '10702' }), [row({ routeId: '10702' }), other], false, 'overnight', 'Irregular')).toBeNull();
  });
  it('has no words where no bus leaves: none in the period, one that only arrives, or one going elsewhere', () => {
    expect(said([row({ stopOwnDepartures: { a: { midday: 4 } } } as Partial<ShapeProperties>)])).toBeNull();
    expect(said([row({ stopOwnDepartures: { c: { overnight: 1 } } } as Partial<ShapeProperties>)])).toBeNull();
    expect(said([row({ tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 1 } }] } })])).toBeNull();
  });
});

// Strategy, 2026-12-27: "A row says 'No trips' only where the saved data shows that no bus with its sign leaves that way in those hours."
describe('CIV-7057: "No trips" needs proof', () => {
  const stops = Object.entries({ mall: 'Finger Lakes Mall', state: '4 State Street', short: 'Glen Shields Av / Dufferin St', full: 'Glen Shields Avenue Loop', art: '36th Street Station', out: 'Outbound Loop' })
    .map(([stopId, stopName]) => ({ type: 'Feature', geometry: null, properties: { stopId, stopName } })) as unknown as GeoJSON.Feature[];
  const line = (headsign: string, last: string, ends: string[] = []) => row({ headsign, stopOrder: ['a', last], tripStarts: { patterns: ends.map(t => ({ t, n: { 5: 1 } })) } });
  const proven = (rows: ShapeProperties[], passesAStop = true) => noOwnBusProven(rows[0], rows, stops, 'overnight', passesAStop);
  it("isn't there where a bus ends at a stop named otherwise than the sign (Centro 21941 to Fingerlakes Mall)", () => {
    expect(proven([line('4 State Street - Fingerlakes Mall', 'mall', ['Finger Lakes Mall']), line('4 State Street - Clark', 'state')], false)).toBe(false);
  });
  it("isn't there where a bus ends short of every row's last stop (YRT 5 to Glen Shields Avenue, CATS 3 to Outbound)", () => {
    expect(proven([line('Glen Shields Avenue', 'full', ['Glen Shields Av / Dufferin St'])])).toBe(false);
    expect(proven([line('Outbound', 'out', ['36th Street Station'])])).toBe(false);
  });
  it('is there where nothing leaves that way, by the stops and the starts alike', () => {
    expect(proven([line('Outbound', 'out')], false)).toBe(true);
    expect(proven([line('Outbound', 'out')], true)).toBe(false);
  });
  it("isn't there where any one saved count has a bus, though the starts and the stops have none", () => {
    const quiet = (over: object) => [{ ...line('Outbound', 'out'), ...over } as ShapeProperties];
    expect(proven(quiet({ stopLoneDepartures: { elsewhere: [330] } }), false)).toBe(false);
    expect(proven(quiet({ departuresByHour: { 5: 1 } }), false)).toBe(false);
    expect(proven(quiet({ stretchMeta: { main: { departuresByHour: { 5: 1 } } } }), false)).toBe(false);
    expect(proven(quiet({ tripStarts: { hours: [5] } }), false)).toBe(false);
    // Cincinnati 74 weekday: its first bus of the day leaves at 5:47 AM.
    expect(proven(quiet({ tripStartFirst: 347, tripStartLast: 486 }), false)).toBe(false);
    // HART 36 weekday: it sets off at 5:55 AM from a stop where nobody can board.
    expect(proven(quiet({ tripStartFirst: 355, tripStartLast: 1315, dropOffOnlyStops: ['a'] }), false)).toBe(true);
    expect(proven(quiet({ departuresByHour: { 9: 1 }, tripStarts: { hours: [9] } }), false)).toBe(true);
  });
  it('is there where every bus goes where another row does', () => {
    expect(proven([line('Clark', 'state', ['Finger Lakes Mall']), line('Fingerlakes Mall', 'mall')])).toBe(true);
    expect(proven([line('Clark', 'state', ['Finger Lakes Mall', 'Garage']), line('Fingerlakes Mall', 'mall')])).toBe(false);
  });
  it("isn't there for a row whose own last stop isn't known (Kamloops 17 to Downtown via Dallas)", () => {
    expect(proven([line('Downtown via Dallas', 'unnamed', ['Finger Lakes Mall']), line('Fingerlakes Mall', 'mall')])).toBe(false);
  });
});
