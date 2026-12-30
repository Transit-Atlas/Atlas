import { describe, expect, it } from 'vitest';
import { keepRowsThatWouldGo } from '../routeCardKeptRows';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { buildRouteCardModel } from '../routeCardModel';
import { buildCurrentRoute } from '../routeCardRoute';
import { routeCardNoNumberWords, routeCardNotices } from '../routeCardNotices';
import { cardGroupLines } from '../routeCardRowHelpers';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import fewOwnTrips from './fixtures/few-own-trips-6775.json';
import dropOffOnlyStretch from './fixtures/drop-off-only-stretch-6775.json';
import lastStopLines from './fixtures/last-stop-lines-6775.json';
import { NO_STRETCH_LINE_CARDS } from '../lastStopLines';
import { fewOwnTripsWords } from '../keptRowWords';
import { readCardAtMapStop } from '../routeCardMapStop';
import pierce590 from './fixtures/pierce-590-weekday-6775.json';
import petaluma302 from './fixtures/petaluma-302-weekday-6775.json';
import fewOwnWeekday from './fixtures/few-own-weekday-6775.json';
import lanta218 from './fixtures/lanta-218-saturday-6775.json';
import hoursLine from './fixtures/hours-line-weekday-6775.json';
import njt161And163 from './fixtures/few-own-njt-161-163-6775.json';
import cdta289 from './fixtures/hours-line-cdta-289-sunday-6775.json';
import irregularStretch from './fixtures/irregular-stretch-6775.json';
import { cardTripsText } from '../routeListRange';
import countNotKnown from './fixtures/count-not-known-6775.json';
import onlyArriving from './fixtures/shared-trips-only-arriving-6775.json';
import ferryArrivals from './fixtures/ferry-arrivals-6775.json';
import ripta6 from './fixtures/ripta-6-weekday-6775.json';
import spaceCoast25 from './fixtures/space-coast-25-weekday-6770.json';

const fixtures = { ...fewOwnTrips, ...fewOwnWeekday, ...lanta218, ...hoursLine, ...njt161And163, ...ripta6, ...irregularStretch, ...countNotKnown, ...onlyArriving, ...ferryArrivals, ...cdta289, ...dropOffOnlyStretch, ...lastStopLines, 'space-coast-25-Weekday': spaceCoast25.features };

// CIV-6775: Ryan's 4-trip rule (2026-11-24, CIV-2232; 2026-12-09, CIV-4873) on cards read at the map's stop. Live release
// release-mxxwrg8t, per-stop fields cut to the stops the cards read.
type Row = { headsign: string; headway: number | undefined; irregular: boolean; words: string | undefined; label: string | undefined };
function card(key: keyof typeof fixtures, day: string, period: PeriodKey, hour: number | null = null): Row[] {
  return groups(key, day, period).flatMap(g => g.rows.map(r => {
    const { value, limitedLabel } = r.display(hour);
    return { headsign: r.feature.headsign ?? '', headway: value.shownHeadway ?? value.headway, irregular: value.rowNoRegular || limitedLabel != null, words: value.edgeText, label: limitedLabel?.replace(/\u2060/g, '').replace(/\s/g, ' ') };
  }));
}
function groups(key: keyof typeof fixtures, day: string, period: PeriodKey, agency = 'a', id?: string, change?: (p: ShapeProperties) => void) {
  const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
  if (change) for (const f of features) change(f.properties as unknown as ShapeProperties);
  normalizeRouteFilterFeatures(features); // as the site does when it loads an agency
  const routeId = id ?? (features[0].properties as { routeId: string }).routeId;
  const layers = { [agency]: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
  const route = buildCurrentRoute(`${agency}::${routeId}`, layers, day as never, period)!;
  const at = (directions: typeof route.directions) => buildRouteCardModel({
    directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
    directionGroups: buildDirectionGroups({ ...route, directions }, period), agencyFeatures: features, period, maxHeadway: Infinity,
    nightView: false, stableColors: false, hideSpan: false,
  } as unknown as Parameters<typeof buildRouteCardModel>[0]);
  const model = keepRowsThatWouldGo(at(route.directions), at(route.lastStopDirections), period);
  return model.groups;
}
const rowTo = (rows: Row[], headsign: string) => rows.find(r => r.headsign === headsign);

// Ryan, 2026-12-22, picked 1: "3 trips from 3–7 PM", in place of a number or "Irregular".
describe('a card row with 1 to 3 of its own buses says its trips (CIV-6775)', () => {
  it('says its trips where it read the filter\'s value (TARTA 10 Saturday PM peak: 3 buses, "every 90")', () => {
    expect(rowTo(card('tarta-10-Saturday', 'Saturday', 'pmPeak'), 'Amazon Rossford')).toMatchObject({ label: '3 trips from 3–7 PM', headway: undefined });
  });
  it('says its trips where the row has no number of its own and would borrow its direction\'s (TARTA 10 weekday evening: 3 buses each way, "every 90" one way)', () => {
    const rows = card('tarta-10-Weekday', 'Weekday', 'evening');
    expect(rowTo(rows, 'Amazon Rossford')).toMatchObject({ label: '3 trips from 7–11 PM', headway: undefined });
    expect(rowTo(rows, 'Downtown')).toMatchObject({ label: '3 trips from 7–11 PM', headway: undefined });
  });
  it('says its trips where only another branch\'s buses bring the stop to 4 (NJ Transit 410 to Mantua, Saturday midday)', () => {
    expect(rowTo(card('njt-410-Saturday', 'Saturday', 'midday'), 'MANTUA')).toMatchObject({ label: '3 trips from 9 AM–3 PM', headway: undefined }); // the stop's hours hold the other branch's too, so the whole period
  });
  it('says its trips where none of its buses is counted at the shared stop (NJ Transit 13 to Industrial Way West, Saturday evening: 3 buses, "every 92")', () => {
    expect(rowTo(card('njt-13-Saturday', 'Saturday', 'evening'), 'INDUSTRIAL WAY WEST VIA CLIFTON COMMONS')).toMatchObject({ label: '3 trips from 7–11 PM', headway: undefined });
  });
  it('never reads the whole stop\'s waits as a range (NJ Transit 163 to Ridgewood Terminal, weekday PM peak: 3 buses, "every 1–36 min")', () => {
    expect(rowTo(card('njt-163', 'Weekday', 'pmPeak'), 'RIDGEWOOD TERMINAL')).toMatchObject({ label: '3 trips from 3–7 PM', headway: undefined });
  });
  it('keeps those trips, and never the shared stop\'s wait, under a hovered or tapped hour (NJ Transit 163 to Ridgewood Terminal, 3, 5 and 6 PM)', () => {
    for (const hour of [15, 17, 18]) expect(rowTo(card('njt-163', 'Weekday', 'pmPeak', hour), 'RIDGEWOOD TERMINAL')).toMatchObject({ label: '3 trips from 3–7 PM', headway: undefined });
  });
  it('leaves its trips on a card that would have no row at all (Vine E, weekday AM peak)', () => {
    expect(card('vine-e', 'Weekday', 'amPeak').map(r => r.label)).toEqual(['2 trips from 7–9 AM']);
  });
  it('keeps the figure of its own buses only with the time they start (NJ Transit 161 to Paterson, Sunday midday: 3 buses, "every 90 min")', () => {
    expect(rowTo(card('njt-161', 'Sunday', 'midday'), 'PATERSON')).toMatchObject({ words: 'every 90 min from 11:46 AM', headway: 90 });
  });
  it('gets no number back from the row\'s own reading under a branch piece (NJ Transit 400, weekday PM peak)', () => {
    expect(rowTo(card('njt-400-Weekday', 'Weekday', 'pmPeak'), 'BLACKWOOD CAMDN COLLEGE')).toMatchObject({ label: '3 trips from 3–7 PM', headway: undefined });
  });
  // CIV-6925: the Belmawr row's own buses gave "3 trips from 3–4 PM and 5–7 PM" on the same card as Blackwood's "3 trips from 3–7 PM".
  it('names one span on every row, so a card has one style for its hours (NJ Transit 400, weekday PM peak)', () => {
    const rows = [...card('njt-400-Weekday', 'Weekday', 'pmPeak'), ...card('njt-400', 'Weekday', 'pmPeak')];
    const said = rows.map(r => (r.words ?? r.label ?? '').replace(/\u2060/g, '').replace(/\s/g, ' ')).filter(w => /^[123] trips? from /.test(w));
    expect(rowTo(rows, 'PHILADELPHIA BELMWR IND PK')?.words?.replace(/\u2060/g, '').replace(/\s/g, ' ')).toBe('3 trips from 3–7 PM');
    expect(said.filter(w => w.includes(' and '))).toEqual([]);
  });
  it('says its trips where the card gave an uneven period\'s range (Space Coast 8 weekday PM peak: 3 buses, "every 92–154 min")', () => {
    expect(rowTo(card('space-coast-8', 'Weekday', 'pmPeak'), 'West Cocoa Loop')).toMatchObject({ label: expect.stringMatching(/^3 trips from /), headway: undefined });
  });
  it('says its trips where its own buses are over an hour apart on a busier stretch (NJ Transit 400 to GP Outlets, weekday midday: 3 buses, "every 120")', () => {
    expect(rowTo(card('njt-400', 'Weekday', 'midday'), 'PHILADELPHIA GP OUTLETS')).toMatchObject({ label: expect.stringMatching(/^3 trips from /), headway: undefined });
  });
  it('reads as before where 4 or more buses reach its last stop, at least 2 more than it would say (NJ Transit 505 to Venice Park: 3 at the map\'s stop, 5 at the last)', () => {
    expect(card('njt-505', 'Weekday', 'midday').find(r => r.headsign.startsWith('VENICE PK'))).toMatchObject({ label: undefined, headway: 137 });
  });
  it('says its trips in place of its branch piece\'s number (NJ Transit 113, 2 buses "every 120")', () => {
    expect(rowTo(card('njt-113', 'Weekday', 'evening'), 'DUNELLEN EXPRESS DUNELLEN SOUTH AVE')).toMatchObject({ label: expect.stringMatching(/^2 trips from /), headway: undefined });
  });
  it('keeps its trips under a hovered or tapped hour with no figure, and gives the hour\'s figure where it has one (TARTA 10 weekday evening)', () => {
    expect(rowTo(card('tarta-10-Weekday', 'Weekday', 'evening', 20), 'Downtown')).toMatchObject({ label: '3 trips from 7–11 PM', headway: undefined });
    expect(rowTo(card('tarta-10-Weekday', 'Weekday', 'evening', 16), 'Downtown')).toMatchObject({ label: undefined, headway: 30 });
  });
  it('says the other direction\'s 2 trips the same way, where it read Irregular (TARTA 10 Saturday PM peak)', () => {
    expect(rowTo(card('tarta-10-Saturday', 'Saturday', 'pmPeak'), 'Downtown')).toMatchObject({ label: '2 trips from 4–6 PM', headway: undefined });
  });
  it('changes the words only: the row still reads as having no number, so the map and its colours stay (TARTA 10)', () => {
    expect(rowTo(card('tarta-10-Saturday', 'Saturday', 'pmPeak'), 'Downtown')?.irregular).toBe(true);
  });
  it('keeps the number with 4 or more of its own buses (TARTA 10 Saturday midday: every 90)', () => {
    expect(rowTo(card('tarta-10-Saturday', 'Saturday', 'midday'), 'Amazon Rossford')).toMatchObject({ irregular: false, headway: 90 });
  });
  it('keeps a figure of an hour where the wait at the map\'s stop is no longer (Space Coast 25, weekday AM peak: every 60)', () => {
    expect(rowTo(card('space-coast-25-Weekday', 'Weekday', 'amPeak'), 'Palm Bay Connector Loop')).toMatchObject({ irregular: false, headway: 60 });
  });
  // Its Shared stretch line would hide that the buses start at 11:10 AM, so it stays off and the direction reads as on the live site (Strategy, 2026-12-25).
  it('reads as before where its new line would hide a late start (NJ Transit 56 to Winfield, weekday midday)', () => {
    expect(groups('njt-56-Weekday', 'Weekday', 'midday').find(g => g.dirId === 1)?.shared).toBeNull();
    expect(rowTo(card('njt-56-Weekday', 'Weekday', 'midday'), 'WINFIELD')).toMatchObject({ irregular: false, headway: 90, words: undefined });
  });
  it('keeps a figure with the words that say when it starts, so the map still draws its line (WestCAT J to BART, Saturday AM peak: 3 buses)', () => {
    expect(rowTo(card('westcat-J', 'Saturday', 'amPeak'), 'BART')).toMatchObject({ irregular: false, words: 'every 44 min from 7:13 AM' });
  });
  it('says how often the stretch runs above a row that leaves most of its buses out, though its own count can not be told (RIPTA 6 weekday midday: 12 buses, every 30)', () => {
    const [group] = groups('ripta-6', 'Weekday', 'midday');
    expect(group.shared).toMatchObject({ label: 'Shared stretch', headway: 30 });
    expect(card('ripta-6', 'Weekday', 'midday').map(r => r.label)).toEqual(['Irregular']);
  });
  // Strategy, 2026-12-23: "Shared stretch: Irregular" above the trips, where 4 or more buses run on the stretch and it has no figure of its own.
  // The 163S's card holds the 163's rows, and its own one school trip is on another stretch. The 163's figure there, 69, is the wait after the
  // last of the six buses (12:51 to 2:01 AM), not a wait between them (4 to 41 min), so it isn't given here.
  it('says the stretch is irregular where it has no figure of its own (NJ Transit 163S weekday late: "2 trips" of 6 buses)', () => {
    const [group] = groups('njt-163S', 'Weekday', 'late', 'njt', '56').filter(g => g.rows.length > 0);
    expect(group.shared).toMatchObject({ label: 'Shared stretch', irregular: { word: 'Irregular' } });
    expect(cardGroupLines(group, 0, 'Irregular').map(l => l.value.replace(/\u2060/g, '').replace(/\s/g, ' '))).toEqual(['Irregular', '2 trips from 11 PM–2 AM']);
  });
  it('adds no such line where the rows say every bus on the stretch (Vine E, TARTA 10)', () => {
    expect(groups('vine-e', 'Weekday', 'amPeak').map(g => g.shared)).toEqual([null]);
    expect(groups('tarta-10-Saturday', 'Saturday', 'pmPeak').every(g => !g.shared?.irregular)).toBe(true);
  });
  it('keeps the row\'s own word on an OC Transpo card with one row and one destination, which has no such line (CIV-3965; 221 weekday AM peak: 2 of 4 buses)', () => {
    const [group] = groups('oc-221', 'Weekday', 'amPeak', 'octranspo').filter(g => g.rows.length > 0);
    expect(group.shared).toBeNull();
    expect(group.rows[0].display(null).limitedLabel).toBe('Irregular');
  });
  // Pierce Transit 590 to Commerce, weekday AM peak: 7:15 and 7:45 at the map's stop, 8:15 and 8:45 at the last stop.
  it('names the hours the buses pass the map\'s stop, not the last stop (Pierce Transit 590)', () => {
    const words = (d: ShapeProperties) => fewOwnTripsWords(readCardAtMapStop(d), 'amPeak')?.words.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
    const row = pierce590 as unknown as ShapeProperties;
    expect(words(row)).toBe('2 trips from 7–8 AM');
    // Where other buses share the stop, its hours aren't the row's alone, so the row gives the whole period.
    const shared = structuredClone(row) as ShapeProperties & { stretchMeta: { main: { departuresByHour: Record<string, number> } } };
    shared.stretchMeta.main.departuresByHour = { ...shared.stretchMeta.main.departuresByHour, 6: 1 };
    expect(words(shared)).toBe('2 trips from 6–9 AM');
  });
  // TARTA 2 to Walmart Oregon, weekday evening read "2 trips from 7–11 PM" over a note that the route runs only from 7–10 PM.
  it('names the hours at the map\'s stop where every bus there in the period is the row\'s own', () => {
    const shared = structuredClone(pierce590) as unknown as ShapeProperties;
    shared.departuresByHour = { ...shared.departuresByHour, 12: 4 };
    expect(fewOwnTripsWords(readCardAtMapStop(shared), 'amPeak')?.words.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe('2 trips from 7–8 AM');
  });
  // The rows' words drop the card's period line, which the stop card reads: it went to "Irregular" (Petaluma 302, weekday AM peak).
  it('leaves the stop card its trips for a route with no number there', () => {
    const words = routeCardNoNumberWords([petaluma302 as unknown as ShapeProperties], 'amPeak');
    expect(words?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe('1 trip from 7–8 AM');
  });
});

// Strategy, 2026-12-23: "3 trips from 3–7 PM" doesn't say no bus runs from 4–5 PM, so the line under the rows that names the break stays.
describe('the hours line under rows that say their trips (CIV-6775)', () => {
  const periodLine = (key: keyof typeof fixtures, day: string, period: PeriodKey) => {
    const features = structuredClone(fixtures[key]) as unknown as GeoJSON.Feature[];
    const layers = { a: { type: 'FeatureCollection', features } } as unknown as Parameters<typeof buildCurrentRoute>[1];
    const route = buildCurrentRoute(`a::${(features[0].properties as { routeId: string }).routeId}`, layers, day as never, period)!;
    const model = buildRouteCardModel({
      directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName,
      directionGroups: buildDirectionGroups(route, period), agencyFeatures: features, period, maxHeadway: Infinity,
      nightView: false, stableColors: false, hideSpan: false,
    } as unknown as Parameters<typeof buildRouteCardModel>[0]);
    const notices = routeCardNotices({ directions: route.directions, model, agencyFeatures: features, period, maxHeadway: Infinity } as unknown as Parameters<typeof routeCardNotices>[0]);
    return { text: notices.period?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '), dropped: notices.dropped.map(d => d.code) };
  };
  it('stays where it names a break inside the rows\' one span (Space Coast 8, weekday PM peak)', () => {
    expect(periodLine('space-coast-8', 'Weekday', 'pmPeak').text).toBe('This route runs only from 3–4 PM and 5–7 PM.');
  });
  it('stays where it names hours no row reaches (LANTA 218, Saturday midday: both rows start at 11 AM)', () => {
    expect(periodLine('lanta-218', 'Saturday', 'midday').text).toBe('This route runs only from 9–10 AM and 11 AM–3 PM.');
  });
  it('goes where a row\'s trips are in an hour it says has no bus (Sunshine Bus, weekday AM peak: "1 trip from 7–8 AM")', () => {
    const line = periodLine('sunshine-2921', 'Weekday', 'amPeak');
    expect(line.text).toBeUndefined();
    expect(line.dropped).toContain('N9');
  });
  it('goes where it leaves out the hour of a row\'s own trip (MVTA 477, weekday midday: a 9 AM trip over "only from 12–1 PM and 2–3 PM")', () => {
    expect(periodLine('mvta-477', 'Weekday', 'midday').text).toBeUndefined();
  });
  it('goes under a Shared stretch line whose trips are counted at another stop (NJ Transit 195, weekday evening: 3 trips over "only from 7–8 PM and 9–10 PM")', () => {
    expect(periodLine('njt-195', 'Weekday', 'evening').text).toBeUndefined();
  });
  // Its buses run every hour of midday somewhere on the route, so "only from 10 AM–12 PM and 1–3 PM" is true only at the map's stop.
  it('adds nothing where a bus the other way runs in the hour it leaves out (PVTA WS, weekday midday)', () => {
    expect(periodLine('pvta-ws', 'Weekday', 'midday').text).toBeUndefined();
  });
  it('nor where only a trip counted stop by stop runs in it (PVTA WS, Saturday midday: 12:03 PM at Ware Walmart)', () => {
    expect(periodLine('pvta-ws-Saturday', 'Saturday', 'midday').text).toBeUndefined();
  });
});

// Strategy, 2026-12-23, after the seventh critic: a count that can't be told where the card reads the row is never said.
describe('a card row whose own buses can\'t be told says no count (CIV-6775)', () => {
  const said = (key: keyof typeof fixtures, day: string, period: PeriodKey) => groups(key, day, period).map(g => cardGroupLines(g, 0, 'Irregular').map(l => `${l.label}: ${l.value}`.replace(/\u2060/g, '').replace(/\s/g, ' ')));
  it('where the map\'s stop has no count of them (LeeTran 140 Sunday AM peak: 1 at the last stop, 2 at the map\'s; Edmonton A22: 1 and 4)', () => {
    expect(JSON.stringify(said('leetran-140', 'Sunday', 'amPeak'))).not.toMatch(/1 trip/);
    expect(JSON.stringify(said('edmonton-A22', 'Weekday', 'amPeak'))).not.toMatch(/\d trip/);
  });
  it('where its hours hold fewer than one of its own stops (SEPTA 98 to Norristown, weekday evening: 1 trip in its hours, 3 or 4 at every stop)', () => {
    expect(JSON.stringify(said('septa-98', 'Weekday', 'evening'))).toMatch(/Norristown Transit Center: every 70 min/);
  });
  it('gives the stretch\'s trips where 2 or 3 buses run on it and the row says fewer (Dayton 43 to Downtown, weekday evening: 1 of 3)', () => {
    expect(said('dayton-43', 'Weekday', 'evening')[0]).toEqual([expect.stringMatching(/^Shared stretch: 3 trips from 7–10 PM$/), expect.stringMatching(/Airport\/Marshalls: 1 trip from 7–11 PM$/)]);
  });
  // MBTA's Hingham/Hull ferry, weekday midday and evening: the line said "3 trips" at Hull or Long Wharf, where those boats only let people off.
  it('but not where nobody can board at the stop the stretch is read at (the same card, that stop marked)', () => {
    const marked = groups('dayton-43', 'Weekday', 'evening', 'a', undefined, d => { d.dropOffOnlyStops = d.stopOrder; });
    expect(marked[0].shared).toBeNull();
  });
  it('and no other line either, in any part of the day (NJ Transit 551 to Philadelphia GP Outlets: "every 59 min" weekday late, "Irregular" for a bus every 30 min weekday PM peak)', () => {
    for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as const) {
      const lines = said('njt-551-Weekday', 'Weekday', period)[0];
      expect(lines.filter(l => /^Shared stretch/.test(l)), period).toEqual([]);
      expect(lines.join(), period).toMatch(/Philadelphia/);
    }
  });
  it('where none of its buses leaves any of its stops in the period, whatever the stretch runs (Cape Cod 14475 to Patriot Square, Saturday AM peak: the 2 buses go to Buzzards Bay)', () => {
    expect(JSON.stringify(said('cape-cod-14475', 'Saturday', 'amPeak'))).not.toMatch(/Patriot Square: 2 trips/);
    expect(JSON.stringify(said('cape-cod-14475', 'Saturday', 'amPeak'))).toMatch(/Buzzards Bay|Irregular/);
  });
  it('where one of them only arrives in the period (Bee-Line 6 to White Plains, Sunday evening: 1 bus at its last stop, none at any other)', () => {
    expect(JSON.stringify(said('beeline-6', 'Sunday', 'evening'))).not.toMatch(/White Plains: 1 trip/);
  });
  it('where one of them only arrives at the map\'s stop (BC Ferries to Duke Point, Saturday midday: 3 at the berths there, 2 leave Tsawwassen)', () => {
    expect(JSON.stringify(said('bc-ferries-12393', 'Saturday', 'midday'))).not.toMatch(/: 3 trips/);
  });
  it('where none of its stops has a count (LeeTran 410 to Bowditch Point Park, weekday evening)', () => {
    expect(JSON.stringify(said('leetran-410', 'Weekday', 'evening'))).not.toMatch(/Bowditch Point Park: 3 trips/);
  });
  it('where none of its stops has a count, whatever its own hours hold (LeeTran 10 to Edison Mall, weekday PM peak: 4 at one stop, 3 at another)', () => {
    expect(JSON.stringify(said('leetran-10', 'Weekday', 'pmPeak'))).toMatch(/Edison Mall: every 73 min/);
  });
  it('where every stop it leaves from has more (BC Ferries to Langdale, weekday midday: 3 leave, 2 arrive in the period)', () => {
    expect(JSON.stringify(said('bc-ferries-12394', 'Weekday', 'midday'))).not.toMatch(/Langdale[^:]*: 2 trips/);
  });
  it('and a Shared stretch line never counts a boat that only arrives (BC Ferries Southern Gulf Islands, Saturday AM peak: 3 call at Village Bay, 2 leave)', () => {
    const lines = JSON.stringify(said('bc-ferries-12422', 'Saturday', 'amPeak'));
    expect(lines).not.toMatch(/Shared stretch/);
    expect(lines).toMatch(/Village Bay[^:]*: every 20–75 min/);
    expect(JSON.stringify(said('bc-ferries-12422', 'Saturday', 'midday'))).not.toMatch(/Shared stretch/);
  });
  it('keeps its number, too, where the stretch\'s trips can\'t be told (NJ Transit 551 to Atlantic City, Saturday AM peak: "every 61 min")', () => {
    expect(JSON.stringify(said('njt-551', 'Saturday', 'amPeak'))).toMatch(/Atlantic City Farley Ser_Pl: every 61 min/);
  });
  it('but a row with no stops in the data keeps its trips, told by the hour they leave (Omaha 120 to 22nd & Cuming, weekday PM peak: 1 trip)', () => {
    expect(JSON.stringify(said('omahametro-120', 'Weekday', 'pmPeak'))).toMatch(/1 trip from 5–6 PM/);
  });
  it('where half or more of them never pass that stop (RTL 99 to St-Bruno, weekday PM peak: 2 of 7)', () => {
    expect(JSON.stringify(said('rtl-99', 'Weekday', 'pmPeak'))).not.toMatch(/2 trips/);
  });
  it('gives no Shared stretch line over an hour from 1 to 3 buses where a row says them all (NFTA 16 to McKinley Mall, Sunday evening: 3 buses, "every 94")', () => {
    const lines = said('nfta-16', 'Sunday', 'evening').find(g => g.some(l => l.includes('McKinley')))!;
    expect(lines.filter(l => /McKinley/.test(l))).toEqual([expect.stringMatching(/McKinley Mall: 3 trips from 7–11 PM$/)]);
    expect(lines.filter(l => /Shared stretch/.test(l))).toEqual([]);
  });
  it('keeps a line that says when the buses stop, beside a row with fewer of them (CDTA 289, Sunday PM peak: 2 of 3 buses; CIV-4873)', () => {
    expect(said('cdta-289', 'Sunday', 'pmPeak')).toContainEqual([expect.stringMatching(/^Shared stretch: every 63 min until 5:28 PM$/), expect.stringMatching(/: 2 trips from /)]);
  });
  it('but reads as before where no row holds the third bus and the row has no count at the map\'s stop (Sonoma County 66, Saturday PM peak; tripsLeftOut.ts)', () => {
    expect(said('sonoma-66', 'Saturday', 'pmPeak')).toEqual([['to Loop: Irregular']]);
  });
  it('beside a row that says every bus, a line that says when they stop goes only when its wait is over an hour (Sacramento 507 weekday 11 PM–2 AM: every 30; VVTA 64 weekday evening: every 69)', () => {
    expect(said('sacrt-507', 'Weekday', 'late')).toContainEqual([expect.stringMatching(/^Shared stretch: every 30 min until 12:07 AM$/), expect.stringMatching(/: 3 trips from 11 PM–2 AM$/)]);
    expect(said('vvta-64', 'Weekday', 'evening')).toContainEqual([expect.stringMatching(/^to Super Target .*: 3 trips from 7–10 PM$/)]);
  });
  // CATS publishes no stop counts; Outbound's here were added by hand so its row can say its trips.
  it('leaves the route lists at "Irregular" where another direction of the card says it (CATS 42, weekday AM peak: Outbound 2 trips, Inbound "Irregular")', () => {
    expect(JSON.stringify(said('cats-42', 'Weekday', 'amPeak'))).toMatch(/Outbound: 2 trips .*Inbound: Irregular|Inbound: Irregular.*Outbound: 2 trips /);
    expect(cardTripsText(fixtures['cats-42'].map(f => f.properties) as unknown as ShapeProperties[], 'amPeak')).toBeUndefined();
  });
  it('keeps the number where the count at the map\'s stop can\'t be told (NJ Transit 403 to Camden County College, weekday PM peak: 3 there, 5 at its last stop)', () => {
    expect(JSON.stringify(said('njt-403', 'Weekday', 'pmPeak'))).toMatch(/Camdn College Branch Avenue: every 62 min/);
  });
});

describe('hours and waits read where boats only arrive (CIV-6775; BC Ferries, release-my0wteco)', () => {
  it('gives the whole part of the day, never the hour the boat arrives (the 9:55 to Powell River gets in at 11:25)', () => {
    const rows = card('bc-ferries-12396-Saturday', 'Saturday', 'midday');
    expect(rows.find(r => r.headsign.startsWith('Powell River'))?.label).toBe('1 trip from 9 AM–3 PM');
  });
  it('never gains a Shared stretch wait counted from boats that only arrive (Southern Gulf Islands, Saturday 3–7 PM: no "every 150 min")', () => {
    const toOtterBay = groups('bc-ferries-12422-Saturday', 'Saturday', 'pmPeak').find(g => g.rows.some(r => r.feature.headsign?.startsWith('Otter Bay')));
    expect(toOtterBay).toBeDefined();
    expect(toOtterBay!.shared).toBeFalsy();
  });
  it('gives the whole part of the day on a route named for hours that are arrivals, whatever its data holds (#2252)', () => {
    const row = Object.values(fixtures).flat().map(f => f.properties as unknown as ShapeProperties).flatMap(r => (['amPeak', 'midday', 'pmPeak', 'evening'] as const).map(period => ({ r, period }))).find(({ r, period }) => fewOwnTripsWords(r, period)?.hours)!;
    const named = fewOwnTripsWords({ ...row.r, agencySlug: 'indigo', routeId: '6' }, row.period)!;
    expect(named.trips).toBe(fewOwnTripsWords(row.r, row.period)!.trips);
    expect(named.hours).toBeUndefined();
    expect(named.span).toEqual({ amPeak: [6, 9], midday: [9, 15], pmPeak: [15, 19], evening: [19, 23] }[row.period]);
  });
});

// Strategy, 2026-12-24: each card reads as it did before the trip counts, until CIV-7068 reads these lines where people board.
describe('the eleven cards named in shared/lastStopLines.ts have no Shared stretch line (CIV-6775, CIV-7068)', () => {
  const named: [agency: string, route: string, direction: number, day: string, period: PeriodKey, says: string, routeId?: string][] = [
    ['njt', '137', 0, 'Weekday', 'evening', '1 trip from 9–10 PM'],
    ['njt', '163S', 1, 'Weekday', 'late', 'every 4–41 min', '56'],
    ['omniride', '563', 1, 'Weekday', 'pmPeak', 'Irregular'],
    ['omniride', '612', 1, 'Weekday', 'evening', 'Irregular'],
    ['omniride', '612', 1, 'Weekday', 'pmPeak', 'Irregular'],
    ['pvpta', 'Green', 1, 'Weekday', 'amPeak', '2 trips from 6–8 AM'],
    ['samtrans', '138', 0, 'Saturday', 'pmPeak', 'Irregular'],
    ['samtrans', '138', 0, 'Weekday', 'pmPeak', 'Irregular'],
    ['the-rapid', '0', 1, 'Weekday', 'evening', 'Irregular'],
    ['vta', 'Green Line', 0, 'Saturday', 'late', '2 trips from 11 PM–1 AM'],
    ['vta', 'Green Line', 0, 'Sunday', 'late', '2 trips from 11 PM–1 AM'],
  ];
  it('names all eleven, and no other', () => {
    expect(named.map(([agency, route, direction, day, period]) => `${agency}::${route}::${direction}|${day}|${period}`).sort()).toEqual([...NO_STRETCH_LINE_CARDS].sort());
  });
  it.each(named)('%s %s, direction %i, %s %s: %s', (agency, route, direction, day, period, says, routeId) => {
    const shown = groups(`named-${agency}-${route}` as keyof typeof fixtures, day, period, agency, routeId, p => { p.day = p.day ?? day; }).filter(g => Number(g.dirId) === direction);
    expect(shown).toHaveLength(1);
    expect(shown[0].shared).toBeNull();
    const lines = cardGroupLines(shown[0], 0, 'Irregular').map(l => l.value.replace(/\u2060/g, '').replace(/\s/g, ' '));
    expect(lines).toEqual([says]);
  });
});
