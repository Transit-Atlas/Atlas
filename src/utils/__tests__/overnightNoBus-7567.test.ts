// CIV-7567: from 2 to 6 AM a stop card gave a destination's night wait at a stop none of its buses come to then. OC Transpo 75 at
// Dominion, weekday: "every 42 min" where the last bus is at 11:23 PM (the night buses run between two other stations).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LeavingHoursByStop } from '../../../shared/leavingHours';
import { stopRoutePeriodBit } from '../../../shared/stopRoutePeriods';
import { dropOtherNightsWords } from '../../../shared/noNumberLines';
import { buildStopRoutes, stopRoutePeriodBits, type StopRoute } from '../../../shared/stopRoutes';

const build = (file: string, slug: string, route: string, stops: string[], period: 'overnight' | 'late', day: 'Weekday' | 'Saturday' | 'Sunday' = 'Weekday', hours?: LeavingHoursByStop, change?: (row: Record<string, any>) => void, partOfStation = false) => {
  const { features, leaving } = JSON.parse(readFileSync(resolve(__dirname, 'fixtures', file), 'utf8')) as { features: GeoJSON.Feature[]; leaving?: LeavingHoursByStop };
  const saved = hours ?? leaving;
  if (change) for (const f of features) change(f.properties!);
  const points = features.map(f => f.properties as { stopId?: string; parentStation?: string; routeIds?: string[]; routePeriodBits?: number[] }).filter(p => p.stopId != null);
  const ids = new Set(features.map(f => f.properties as { stopId?: string; routeId?: string }).filter(p => p.stopId == null).map(p => p.routeId!));
  return buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(stops) }, routesByAgency: { [slug]: ids },
    routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(points as never) },
    layers: { [slug]: { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection }, day, period, ...(saved || partOfStation ? { leavingByAgency: { [slug]: { hours: saved, stationOf: (id: string) => points.find(p => p.stopId === id)?.parentStation } } } : {}),
  }).filter(r => r.shortName === route).flatMap(r => (r.noNumber ? [['the route', r.noNumber.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')]] : r.branches.map(b => [b.headsign, b.rowHeadway ?? b.tripsText?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? null])));
};

const SEPTA_63_BEFORE = [['Overbrook Rail Station', 35], ['Lankenau Medical Center', 35], ['Lankenau Medical Center via Produce Market', 35]];

describe('overnight rows at a stop with no bus from 2 to 6 AM (CIV-7567)', () => {
  it('OC Transpo 75 at Dominion has no overnight row for any destination', () => {
    expect(build('octranspo-75-dominion-weekday-7567.json', 'octranspo', '75', ['3013_stn', '3836', '9486'], 'overnight')).toEqual([]);
  });
  it('SFMTA 38 to Transit Center keeps its overnight row at Geary & St Joseph\'s, where 9 buses leave (CIV-3910)', () => {
    expect(build('sfmta-38-14765-weekday-7567.json', 'sfmta', '38', ['14765'], 'overnight')).toEqual([['Transit Center', 31]]);
  });
  it('CTA 4 northbound at 18241 lists the destination its 7 buses go to, never the one none go to', () => {
    const rows = build('cta-4-18241-weekday-7567.json', 'cta', '4', ['18241'], 'overnight');
    expect(rows).toEqual([['Columbus & Randolph', '7 trips from 5–6 AM']]);
  });
  // Its Sunday night's last buses are on Monday's list, so nothing on the row counts them; the stop's saved hours do, so the route keeps a line.
  it('CTA 62 at 17592 still lists the route on a Sunday, whose 3 buses leave from 5 AM', () => {
    expect(build('cta-62-17592-sunday-7567.json', 'cta', '62', ['17592'], 'overnight', 'Sunday')).toEqual([['the route', 'Irregular']]);
  });
  it('OC Transpo 39 at 196, a stop only a branch serves, keeps the destination its 5 buses go to', () => {
    expect(build('octranspo-39-196-sunday-7567.json', 'octranspo', '39', ['196'], 'overnight', 'Sunday').map(([sign]) => sign)).toEqual(["Place d'Orléans"]);
  });
  // Its four buses from 4:22 AM are on Monday's list, so its own count reads 0; the one bus via Produce Market on Sunday's list is Saturday night's,
  // whose card has no line for it, so it stays here as on main: no bus is left off every day's card.
  it('SEPTA 63 at 24439 on a Sunday lists Overbrook Rail Station, whose early buses belong to that night', () => {
    expect(build('septa-63-24439-sunday-7567.json', 'septa', '63', ['24439'], 'overnight', 'Sunday')).toEqual([['Overbrook Rail Station', 35], ['Lankenau Medical Center via Produce Market', 35]]);
  });
  // No destination had a row there, so the route's own line stays with the words it had.
  it.each([['9', '929', 'Sunday', '4 trips from 2–4 AM'], ['9', '17183', 'Sunday', '12 trips from 2–6 AM'], ['60', '6901', 'Saturday', 'Irregular']] as const)(
    'CTA %s at %s, %s, keeps the route\'s own line, never one destination\'s wait alone', (route, stop, day, words) => {
      expect(build(`cta-${route}-${stop}-${day.toLowerCase()}-7567.json`, 'cta', route, [stop], 'overnight', day)).toEqual([['the route', words]]);
    });
  // Friday night's buses are on Saturday's own list, and Saturday night's on Sunday's: the 4 said 5 trips. The 77 also has a bus of Saturday's own in
  // an hour that night has others, so it gives no number: adding up two mornings says more than come on either (Strategy, 2026-12-26).
  it.each([['77', '9225', 'Irregular', 'Belmont & Halsted Terminal'], ['4', '2893', '4 trips from 5–6 AM', 'Columbus & Randolph']])(
    'CTA %s at %s, Saturday, counts Saturday night\'s buses in the hours they leave', (route, stop, words, sign) => {
      expect(build(`cta-${route}-${stop}-saturday-7567.json`, 'cta', route, [stop], 'overnight', 'Saturday')).toEqual([[sign, words]]);
    });
  // The night's own count is 0, and Friday night's buses are on Saturday's own morning, so the line stays (Strategy, 2026-12-27: both mornings).
  it('SEPTA 68 to Broad-Oregon at 356 reads "Irregular" on a Saturday night with none of its buses, as Friday night has some', () => {
    expect(build('septa-68-356-saturday-7567.json', 'septa', '68', ['356'], 'overnight', 'Saturday')).toEqual([['the route', 'Irregular']]);
  });
  // A route's last line goes only where both mornings are known to have no bus of the route (Strategy, 2026-12-27).
  it.each([['no bus on either morning', '', []], ['hours that aren\'t known', 'q?', [['the route', 'Irregular']]]] as const)(
    'SEPTA 68 at 356 on a Saturday night, with %s', (_, weekday, rows) => {
      expect(build('septa-68-356-saturday-7567.json', 'septa', '68', ['356'], 'overnight', 'Saturday', { 68: { 356: [weekday, '', ''] } })).toEqual(rows);
    });
  it('CTA 77 at 9224 on a Saturday still loses St. Joseph Hospital, as the card keeps the 77\'s other line', () => {
    const rows = build('cta-77-9224-saturday-7567.json', 'cta', '77', ['9224'], 'overnight', 'Saturday');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map(([sign]) => sign)).not.toContain('St. Joseph Hospital');
  });
  // The 5:43 AM bus, signed Florence - Garfield, is counted on Jaboneria's line, which has no night number and so no words.
  it('LA Metro 111 at 1423, weekday, keeps Florence / Garfield while the line that counts its bus has no words', () => {
    const at = (change?: (row: Record<string, any>) => void) => build('lacmta-111-1423-weekday-7567.json', 'lacmta', '111', ['1423'], 'overnight', 'Weekday', undefined, change).map(([sign]) => sign);
    expect(at()).toContain('Florence / Garfield');
    // legitimate: it still goes where no bus leaves that another line doesn't show
    expect(at(row => { delete row.stopNightsElsewhere; })).not.toContain('Florence / Garfield');
  });
  it('OC Transpo 75 at 3011_stn, Saturday, never lists Cambrian, and keeps Barrhaven Centre', () => {
    const signs = build('octranspo-75-3011_stn-saturday-7567.json', 'octranspo', '75', ['3011_stn', '9944', '9947'], 'overnight', 'Saturday').map(([sign]) => sign);
    expect(signs).toEqual(['Barrhaven Centre']);
  });
  // The file counts Barrhaven Centre's buses there on the station's record and on no bay, and a bay's card doesn't read that record: the line went from 17
  // bays' cards while its buses ran. Where the station has none either, it still goes.
  it.each([
    ['Lincoln Fields', '3014_stn', ['160', '2452', '4042', '5520', '9487', '10159', '10160', '10161', '10162']],
    ["Tunney's Pasture", '3011_stn', ['9942', '9943', '9944', '9945', '9946', '9947', '9948', 'NA998']],
  ] as const)('OC Transpo 75 at a bay of %s keeps the destination whose buses only the station\'s record counts', (_, station, bays) => {
    const signs = (change?: (p: Record<string, any>) => void) => build('octranspo-75-bays-weekday-7567.json', 'octranspo', '75', [...bays], 'overnight', 'Weekday', undefined, change, true).map(([sign]) => sign);
    expect(signs()).toContain('Barrhaven Centre');
    expect(signs(p => { if (p.headsign === 'Barrhaven Centre') p.stopOwnDepartures[station].overnight = 0; })).not.toContain('Barrhaven Centre');
  });
  it('CTA 62 at 326, Sunday, keeps the route\'s own line', () => {
    expect(build('cta-62-326-sunday-7567.json', 'cta', '62', ['326'], 'overnight', 'Sunday')).toEqual([['the route', 'Irregular']]);
  });
  it('GCRTA 28-28A at Stokes Windermere never counts the same trips at a bay and at the station', () => {
    const rows = build('gcrta-28-stokes-saturday-7567.json', 'gcrta', '28-28A', ['place_xe222', '04442', '11353', '14921', '14922'], 'overnight', 'Saturday');
    expect(rows).toContainEqual(['Stokes Windermere Sta', '5 trips from 2–6 AM']);
  });
  // The subway's 4 read as Bee-Line's at Paul Av & Mosholu Pkwy: Bee-Line's 4 has no row there at night, but was listed first. Here CTA 9 is that route.
  it('a card two agencies share names the one whose destinations it lists', () => {
    const load = (file: string) => (JSON.parse(readFileSync(resolve(__dirname, 'fixtures', file), 'utf8')) as { features: GeoJSON.Feature[] }).features;
    const cta = load('cta-9-929-sunday-7567.json'), septa = load('septa-63-24439-sunday-7567.json').map(f => (f.properties?.stopId == null ? { ...f, properties: { ...f.properties, routeShortName: '9' } } : f));
    const ids = (fs: GeoJSON.Feature[]) => new Set(fs.flatMap(f => (f.properties?.stopId == null ? [f.properties!.routeId as string] : [])));
    const lines = buildStopRoutes({
      siblingIdsByAgency: { cta: new Set(['929']), septa: new Set(['24439']) }, routesByAgency: { cta: ids(cta), septa: ids(septa) },
      layers: { cta: { type: 'FeatureCollection', features: cta }, septa: { type: 'FeatureCollection', features: septa } }, day: 'Sunday', period: 'overnight',
    });
    expect(lines.map(r => [r.shortName, r.agencySlug, r.branches[0]?.headsign])).toEqual([['9', 'septa', 'Overbrook Rail Station']]);
  });
  // Its trains from 5:14 AM count as Friday night's, and the weekday card has none to Utica Av, so the line stays by name (Strategy, 2026-12-27).
  it('the subway\'s 4 at Woodlawn, Saturday, keeps its line to Crown Hts-Utica Av', () => {
    expect(build('nyct-subway-4-401-saturday-7567.json', 'nyct-subway', '4', ['401', '401N', '401S'], 'overnight', 'Saturday')).toEqual([['New Lots Av', 20], ['Crown Hts-Utica Av', '1 trip from 5–6 AM']]);
  });
  // Its own count is the 2:00 AM bus alone; the 2:34, 3:09 and 3:44 leave that night too, on Monday's list, so "1 trip" would hide three (Strategy, 2026-12-31).
  it('SEPTA 63 at 24468, Sunday, keeps "every 35" to Lankenau Medical Center via Produce Market', () => {
    expect(build('septa-63-24468-sunday-7567.json', 'septa', '63', ['24468'], 'overnight', 'Sunday')).toEqual(SEPTA_63_BEFORE);
  });
  // Their day starts at about 3 AM, so the night rule counts these buses for the night before, and each read "Irregular" (Strategy, 2026-12-31; CIV-8064).
  it.each([
    ['dart-red-22729-sunday-7567.json', 'dart', 'RED', '22729', 'Sunday', 'RED LINE - PARKER ROAD', '2 trips from 3–4 AM and 5–6 AM'],
    ['dart-orange-22749-sunday-7567.json', 'dart', 'ORANGE', '22749', 'Sunday', 'the route', 'Runs only from 5–6 AM'],
    ['metro-transit-54-56680-saturday-7567.json', 'metro-transit', '54', '56680', 'Saturday', 'Ltd Stop / Mall Amer / Via Airport', '1 trip from 5–6 AM'],
    ['pace-bus-379-379w0300-saturday-7567.json', 'pace-bus', '379', '379w0300', 'Saturday', 'Midway CTA Station', '1 trip from 3–4 AM'],
  ] as const)('%s keeps its words from 2 to 6 AM', (file, slug, route, stop, day, sign, words) => {
    expect(build(file, slug, route, [stop], 'overnight', day)).toEqual([[sign, words]]);
  });
  // The Weekday card there shows no line to Patapsco, so its two Saturday morning buses would be on no card (Strategy, 2026-12-31; CIV-7277).
  it('Maryland 75 at 3320, Saturday, keeps "every 60" to Patapsco Station', () => {
    expect(build('mta-maryland-75-3320-saturday-7567.json', 'mta-maryland', '75', ['3320'], 'overnight', 'Saturday').sort()).toEqual([['ARUNDEL MILLS SHOPPING CENTER', 60], ['PATAPSCO STATION', 60]]);
  });
  // A file built before the night counts, or last week's put back, can't say which night a bus belongs to, so its cards read as they did then:
  // on SEPTA's live file 314 lines went though a bus ran that night (Strategy2, 2026-12-28).
  it.each([
    ['septa-63-24439-sunday-7567.json', 'septa', '63', ['24439'], 'Sunday', SEPTA_63_BEFORE],
    ['cta-77-9225-saturday-7567.json', 'cta', '77', ['9225'], 'Saturday', [['St. Joseph Hospital', 31]]],
    ['cta-4-18241-weekday-7567.json', 'cta', '4', ['18241'], 'Weekday', [['State & Washington', 33]]],
  ] as const)('%s without the night counts reads as before them', (file, slug, route, stops, day, rows) => {
    const before = (p: Record<string, any>) => { delete p.nightsCounted; delete p.stopNightDepartures; };
    expect(build(file, slug, route, [...stops], 'overnight', day, undefined, before)).toEqual(rows);
  });
  // The stop's own list has no trips from 2 to 6 AM and its row reads none, so main's card was blank there; that night's three buses, on Monday's
  // list, add no line (Strategy, 2026-12-27: a blank stays blank).
  it('a stop whose card was blank stays blank, though that night has buses on the next day\'s list', () => {
    const blank = (p: Record<string, any>) => {
      if (p.routePeriodBits) p.routePeriodBits = p.routePeriodBits.map((b: number) => b & ~stopRoutePeriodBit('Sunday', 'overnight'));
      else { delete p.directionFilterHeadwayByPeriod; p.stopPeriodEdges = { 17592: { overnight: [0, 0, 0] } }; }
    };
    const before = (p: Record<string, any>) => { blank(p); delete p.nightsCounted; delete p.stopNightDepartures; };
    const card = (change: (p: Record<string, any>) => void) => build('cta-62-17592-sunday-7567.json', 'cta', '62', ['17592'], 'overnight', 'Sunday', undefined, change);
    expect(card(before)).toEqual([]);
    expect(card(blank)).toEqual([]);
  });
  // CTA 4 at 18241 with a night bus of no row's: the idle line stays only while no line left names where that bus goes (Strategy, 2026-12-30).
  describe('a night bus under a sign with no row', () => {
    it.each([['cta', '20', '386', 'Sunday', 'Washington & Wabash'], ['lacmta', '51', '5506', 'Saturday', 'Avalon Station'], ['lacmta', '162', '14566', 'Saturday', 'Fallbrook / Ventura'], ['ttc', '334', '14950', 'Saturday', 'Kennedy']] as const)(
      '%s %s at %s, %s, keeps its line to %s', (slug, route, stop, day, sign) => {
        const file = `${slug}-${route}-${stop}-${day.toLowerCase()}-7567.json`, signs = (change?: (row: Record<string, any>) => void) => build(file, slug, route, [stop], 'overnight', day, undefined, change).map(([to]) => to);
        expect(signs()).toContain(sign);
        expect(signs(p => { delete p.stopNightsElsewhere; })).not.toContain(sign);
      });
    const rows = (left: string[] | undefined, idle: string[] | undefined) => build('cta-4-18241-weekday-7567.json', 'cta', '4', ['18241'], 'overnight', 'Weekday', undefined, p => {
      const to = p.headsign === 'Columbus & Randolph' ? left : idle;
      if (p.stopId == null && to) p.stopNightsElsewhere = { 18241: to };
    }).map(([sign]) => sign);
    it('keeps the idle line where no line left goes to its last stop, as on main', () => {
      expect(rows(['x'], ['x'])).toHaveLength(2);
      expect(rows(['x', 'y'], ['x'])).toHaveLength(2);
    });
    it('leaves it off where a line left goes there, or nothing is marked', () => {
      expect(rows([], ['x'])).toEqual(['Columbus & Randolph']);
      expect(rows(['y'], ['x'])).toEqual(['Columbus & Randolph']);
      expect(rows(undefined, undefined)).toEqual(['Columbus & Randolph']);
    });
    it('leaves it off where the route\'s own line takes its place', () => {
      expect(build('cta-62-17592-sunday-7567.json', 'cta', '62', ['17592'], 'overnight', 'Sunday', undefined, p => { if (p.stopId == null) p.stopNightsElsewhere = { 17592: ['x'] }; })).toEqual([['the route', 'Irregular']]);
    });
  });
});

// DART Orange at 22749, Sunday: "Runs only from 5–6 AM" was right, and read "Irregular" only because the day's list also has another night's trip.
describe("a route's own line whose day also lists another night's trip (CIV-7567)", () => {
  const read = (text: string, hours: string | undefined, own?: number) => {
    const lines = new Map([['ORANGE', { shortName: 'ORANGE', branches: [], noNumber: { rKey: 'dart::1', text, ...(own != null ? { own } : {}) } } as unknown as StopRoute]]);
    dropOtherNightsWords(lines, new Set(['ORANGE']), new Map([['ORANGE', { slug: 'dart', routeIds: ['1'] }]]), {
      siblingIdsByAgency: { dart: new Set(['22749']) }, routesByAgency: { dart: new Set(['1']) }, layers: {}, day: 'Sunday', period: 'overnight',
      ...(hours == null ? {} : { leavingByAgency: { dart: { hours: { 1: { 22749: ['', '', hours] } }, stationOf: () => null } } }),
    });
    return lines.get('ORANGE')!.noNumber!.text;
  };
  it.each([
    ['its hours are the ones buses leave in', 'Runs only from 5–6 AM', 't2', undefined, 'Runs only from 5–6 AM'],
    ['its number and hours are the buses\' own', '2 trips from 5–6 AM', 't2', undefined, '2 trips from 5–6 AM'],
    ['its words came from the stop\'s own buses', '4 trips from 2–4 AM', undefined, 4, '4 trips from 2–4 AM'],
    ['its number counts another night\'s', '1 trip from 5–6 AM', 't2', undefined, 'Irregular'],
    ['a bus leaves in an hour it leaves out', 'Runs only from 5–6 AM', 's12', undefined, 'Irregular'],
    ['the hours aren\'t known', 'Runs only from 5–6 AM', undefined, undefined, 'Irregular'],
  ] as const)('%s: "%s"', (_, text, hours, own, says) => { expect(read(text, hours, own)).toBe(says); });
});
