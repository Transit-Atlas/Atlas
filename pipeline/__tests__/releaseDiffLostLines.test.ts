import { describe, expect, it } from 'vitest';
import { agencySort, bareLongName, evaluateAgency, LIVE_END_GAP_DAYS, lostLines, type ArtifactSummary } from '../releaseDiff.js';
import { calendarNameOutlivesEnd, endedServiceByRoute, type EndedRoute } from '../seasonalPause.js';

// CIV-3974 (Strategy, CIV-3962): a line lost to a calendar ending with nothing replacing it is listed whatever the share.
// Advance Transit was caught only because 3 of 12 routes is 25%; 3 of 150 raised nothing, and the Green Route calendar
// named "Nov - May" ending 2026-12-01 was never shown to the reviewer (#2074).
const TODAY = '20261203';
const summary = (lines: string[], extra: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  counts: { stops: 1000, stopPoints: 1000, routes: lines.length, lines: lines.length },
  modes: ['Bus'], contentHash: lines.join(), routeSignatures: lines.map(l => `${l}|0,0|1,1`),
  lineRouteIds: Object.fromEntries(lines.map(l => [l, [`r${l}`]])),
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  ...extra,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));

describe('lost lines in the release gate (CIV-3974)', () => {
  const ended: Record<string, EndedRoute> = { r2: { end: '20261201', service: 'Nov - May' }, r3: { end: '20261130', service: 'WKDY' } };

  it('lists 3 lost lines of 150, under the 20% drop, with each calendar end', () => {
    const live = summary(many(150));
    const next = summary(many(150).filter(l => !['2', '3', '4'].includes(l)), { endedRoutes: ended });
    const flags = evaluateAgency({ slug: 'big', live, next, allowMissingLive: false }, [], TODAY);
    const lost = flags.filter(f => f.flag === 'line-lost');
    expect(lost).toHaveLength(1);
    expect(lost[0].level).toBe('red');
    expect(lost[0].message).toContain('3 lines live has are gone');
    expect(lost[0].message).toContain('2 calendar "Nov - May" ended 20261201, though its name runs to May');
    expect(lost[0].message).toContain('3 calendar "WKDY" ended 20261130');
    expect(lost[0].message).toContain('4 not in the feed');
    expect(flags.some(f => f.flag === 'drop')).toBe(false);
  });

  it('lists a line that runs again later in the feed, and passes it (CIV-6064)', () => {
    const next = summary(['1'], { resumingRoutes: { r2: '20270501' }, endedRoutes: ended });
    expect(lostLines(summary(['1', '2', '3']), next).map(l => [l.text, l.pass])).toEqual([
      ['2 has no trips in the week read; runs again later in this feed, first on 20270501', 'later'], ['3 calendar "WKDY" ended 20261130', undefined]]);
  });

  it('raises nothing when no line is lost', () => {
    const flags = evaluateAgency({ slug: 'same', live: summary(many(5)), next: summary(many(5)), allowMissingLive: false }, [], TODAY);
    expect(flags.some(f => f.flag === 'line-lost')).toBe(false);
  });
});

describe('endedServiceByRoute (CIV-3974)', () => {
  const cal = (service_id: string, start_date: string, end_date: string) =>
    ({ service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date, end_date });
  const week = ['20261207', '20261208', '20261209', '20261210', '20261211'];

  it('names the calendar that served a route last, for routes with no service this week or later', () => {
    const out = endedServiceByRoute({
      calendar: [cal('Nov - May', '20261101', '20261201'), cal('Fall', '20260901', '20261115'), cal('Main', '20260101', '20271231')],
      calendarDates: [],
      trips: [{ route_id: 'green', service_id: 'Nov - May' }, { route_id: 'green', service_id: 'Fall' }, { route_id: 'blue', service_id: 'Main' }],
      weekDates: week,
      resuming: {},
    });
    expect(out).toEqual({ green: { end: '20261201', service: 'Nov - May' } });
  });

  it("keeps the calendar's own name where the feed gives one (service_name, Advance Transit #2074)", () => {
    const out = endedServiceByRoute({
      calendar: [{ ...cal('c_71970_b_86964_d_31', '20261101', '20261201'), service_name: 'Green Route Nov - May (Weekday)' } as never],
      calendarDates: [],
      trips: [{ route_id: '7127', service_id: 'c_71970_b_86964_d_31' }],
      weekDates: week,
      resuming: {},
    });
    expect(out).toEqual({ 7127: { end: '20261201', service: 'c_71970_b_86964_d_31', name: 'Green Route Nov - May (Weekday)' } });
  });

  it('skips a route that resumes later, and reads an added date past the calendar end', () => {
    const out = endedServiceByRoute({
      calendar: [cal('A', '20261101', '20261130'), cal('B', '20261101', '20261130')],
      calendarDates: [{ service_id: 'B', date: '20261203', exception_type: '1' }],
      trips: [{ route_id: 'x', service_id: 'A' }, { route_id: 'y', service_id: 'B' }],
      weekDates: week,
      resuming: { x: '20270601' },
    });
    expect(out).toEqual({ y: { end: '20261203', service: 'B' } });
  });
});

describe('calendarNameOutlivesEnd (CIV-3974)', () => {
  it('flags a month-range name that ends before its named last month', () => {
    expect(calendarNameOutlivesEnd('Nov - May', '20261201')).toBe('May');
    expect(calendarNameOutlivesEnd('Winter November to April', '20260115')).toBe('April');
  });
  it('accepts an end in the named month or just after, and names without a range', () => {
    expect(calendarNameOutlivesEnd('Nov - May', '20270531')).toBeNull();
    expect(calendarNameOutlivesEnd('Nov - May', '20270601')).toBeNull();
    expect(calendarNameOutlivesEnd('WKDY', '20261201')).toBeNull();
  });
});

// CIV-4307 (#2211): Sonoma County Transit's feed switch (dry run 47609589849) held two lines that were not lost. 40 is
// renamed 40x in the new feed (same name, "Sonoma, Petaluma"), and 66X's only calendar ended 2026-10-31 with the old
// feed, before the new one starts 2026-11-17. Both pass, listed in yellow; a line really lost still holds red.
describe('lost lines that pass: renamed, or ended with the live feed (CIV-4307)', () => {
  const ends: Record<string, string> = { '10': '-122.700,38.440|-122.640,38.230', '40': '-122.460,38.290|-122.640,38.240', '40x': '-122.461,38.291|-122.641,38.239', '66': '-122.800,38.550|-122.790,38.540', '66X': '-122.810,38.550|-122.800,38.545' };
  const sonoma = (lines: string[], names: Record<string, string>, extra: Partial<ArtifactSummary> = {}) =>
    summary(lines, { routeSignatures: lines.map(l => `${l}|${ends[l] ?? '0,0|1,1'}`), lineLongNames: names, ...extra });
  // Sonoma runs 26 lines either side; the filler keeps the two missing ones under the drop guard's 20%, as in the dry run.
  const filler = many(20).map(n => `F${n}`);
  const live = sonoma([...filler, '10', '40', '66', '66X'], { '10': 'Santa Rosa, Petaluma', '40': 'Sonoma, Petaluma', '66': 'Windsor Shuttle', '66X': 'Windsor Town Green Shuttle' });
  const next = sonoma([...filler, '10', '40x', '66', '36'], { '10': '10 - Santa Rosa, Petaluma', '40x': '40x - Sonoma, Petaluma', '66': '66 - Windsor Shuttle' });
  const service = { start: '20261117', end: '20270213', liveFeedExpiry: '20261031' };

  it('passes the Sonoma switch: 40 renamed 40x, 66X ended with the live feed', () => {
    const flags = evaluateAgency({ slug: 'sonoma-county', live, next, service, allowMissingLive: false }, [], TODAY);
    const lost = flags.filter(f => f.flag === 'line-lost');
    expect(lost.map(f => f.level)).toEqual(['yellow']);
    expect(lost[0].message).toContain('40 renamed 40x (same name, same ends)');
    expect(lost[0].message).toContain('66X ended with the live feed on 20261031, before this feed starts 20261117');
    expect(agencySort(flags, 'sonoma-county')).toBeNull();
  });

  it('holds a line whose live feed runs past the new feed start', () => {
    const lost = lostLines(live, next, { ...service, liveFeedExpiry: '20261231' });
    expect(lost.find(l => l.line === '66X')).toEqual({ line: '66X', text: '66X not in the feed' });
    expect(lost.find(l => l.line === '40')?.pass).toBe('renamed');
  });

  it('holds a line dropped at a next-day handover (UTA 667: live ends 20261205, new starts 20261206)', () => {
    expect(lostLines(live, next, { ...service, liveFeedExpiry: '20261116' }).find(l => l.line === '66X')?.pass).toBeUndefined();
    expect(lostLines(live, next, { ...service, liveFeedExpiry: `${Number(service.start) - LIVE_END_GAP_DAYS}` }).find(l => l.line === '66X')?.pass).toBe('ended');
  });

  it('holds a line when the live feed end is unknown', () => {
    expect(lostLines(live, next).find(l => l.line === '66X')?.pass).toBeUndefined();
  });

  it('holds a short-name change with a different long name', () => {
    const other = sonoma(['10', '40x', '66'], { '10': 'Santa Rosa, Petaluma', '40x': 'Sonoma Plaza Loop', '66': 'Windsor Shuttle' });
    expect(lostLines(live, other).find(l => l.line === '40')).toEqual({ line: '40', text: '40 not in the feed' });
  });

  it('holds a same-name line whose ends are elsewhere', () => {
    const moved = summary(['10', '40x', '66'], {
      routeSignatures: ['10|' + ends['10'], '40x|-122.300,38.100|-122.200,38.000', '66|' + ends['66']],
      lineLongNames: { '40x': '40x - Sonoma, Petaluma' },
    });
    expect(lostLines(live, moved).find(l => l.line === '40')?.pass).toBeUndefined();
  });

  it('does not match a rename to a line live already has', () => {
    const both = summary(['10', '66'], { routeSignatures: ['10|' + ends['40x'], '66|' + ends['66']], lineLongNames: { '10': '10 - Sonoma, Petaluma', '66': 'Windsor Shuttle' } });
    expect(lostLines(live, both).find(l => l.line === '40')?.pass).toBeUndefined();
  });

  it('reads a long name without its own short-name prefix', () => {
    expect(bareLongName('40x - Sonoma, Petaluma', '40x')).toBe('sonoma, petaluma');
    expect(bareLongName('Sonoma,  Petaluma', '40')).toBe('sonoma, petaluma');
    expect(bareLongName('400 Express', '40')).toBe('400 express');
  });
});

// CIV-4398 (Ryan's pick 1, 2026-12-07): "Let the gate pass a line that ends on its own date, or a seasonal line, and list each
// one on the gate's report." A line whose own calendar ends before the feed does passes, listed; a contradiction or a line
// with no visible reason stays held.
describe('lost lines that end on their own date (CIV-4398)', () => {
  const filler = many(30).map(n => `F${n}`);

  it('passes OC Transpo 404/405/406: event shuttles on calendar "12", ended 20261219 by calendar_dates, feed to 20270425', () => {
    const live = summary([...filler, '404', '405', '406']);
    const ended: Record<string, EndedRoute> = { r404: { end: '20261219', service: '12' }, r405: { end: '20261219', service: '12' }, r406: { end: '20261219', service: '12' } };
    const next = summary(filler, { endedRoutes: ended });
    const flags = evaluateAgency({ slug: 'octranspo', live, next, service: { start: '20261206', end: '20270425', liveFeedExpiry: '20261220' }, allowMissingLive: false }, [], TODAY);
    const lost = flags.filter(f => f.flag === 'line-lost');
    expect(lost.map(f => f.level)).toEqual(['yellow']);
    expect(lost[0].message).toContain('404 calendar "12" ended 20261219, before the feed ends 20270425');
    expect(lost[0].message).toContain('406 calendar "12" ended 20261219');
  });

  it('passes SEPTA M1 Bus: shuttle service 940 ends 20261219 while the rail M1 runs the feed to 20270220', () => {
    const live = summary([...filler, 'M1 Bus']);
    const next = summary(filler, { endedRoutes: { 'rM1 Bus': { end: '20261219', service: '940' } } });
    const lost = lostLines(live, next, { start: '20261122', end: '20270220', liveFeedExpiry: '20270101' });
    expect(lost).toEqual([{ line: 'M1 Bus', text: 'M1 Bus calendar "940" ended 20261219, before the feed ends 20270220', pass: 'own-end' }]);
  });

  it('reads the latest calendar end where the feed gives one', () => {
    const next = summary(filler, { endedRoutes: { r404: { end: '20261219', service: '12' } } });
    expect(lostLines(summary([...filler, '404']), next, { start: '20261206', end: '20261219', calendarEnd: '20270425' })[0].pass).toBe('own-end');
  });

  it('holds a line whose calendar ends with the feed, or when the feed end is unknown', () => {
    const next = summary(filler, { endedRoutes: { r404: { end: '20261219', service: '12' } } });
    expect(lostLines(summary([...filler, '404']), next, { start: '20261206', end: '20261219' })[0].pass).toBeUndefined();
    expect(lostLines(summary([...filler, '404']), next)[0].pass).toBeUndefined();
  });

  it('still holds a calendar whose name runs past its end (Advance Transit "Nov - May" ending Dec 1)', () => {
    const next = summary(filler, { endedRoutes: { r2: { end: '20261201', service: 'Nov - May' } } });
    const [line] = lostLines(summary([...filler, '2']), next, { start: '20261117', end: '20270530' });
    expect(line.pass).toBeUndefined();
    expect(line.contradiction).toContain('though its name runs to May');
  });

  it('still holds a line lost for no visible reason', () => {
    expect(lostLines(summary([...filler, '9']), summary(filler), { start: '20261206', end: '20270410', liveFeedExpiry: '20261205' })[0])
      .toEqual({ line: '9', text: '9 not in the feed' });
  });
});

// CIV-5041 (#1549): METS (Evansville) renamed every line in its 2026 feed, and the old feed's long names were garbled
// ("Road Fulton Road"). The same-name match missed 6 lines that still run, so the refresh was held (run 48656020202).
// One name's distinctive words within the other's, plus a shared end, now passes them; anything less holds.
describe('lost lines renamed with a changed name (CIV-5041)', () => {
  const downtown = '-87.5700,37.9740';
  const ends: Record<string, string> = {
    b186ad35: `${downtown}|-87.6200,37.9800`, '3': `${downtown}|-87.6201,37.9801`,
    '84388c1f': `${downtown}|-87.4900,37.9700`, '15': `${downtown}|-87.4901,37.9701`,
    f093bd8d: `${downtown}|-87.6700,37.9640`, '19': `${downtown}|-87.6701,37.9641`, '21': `${downtown}|-87.6702,37.9642`,
    b245f4bb: `${downtown}|-87.5800,38.0000`, '7': `${downtown}|-87.5801,38.0001`,
    farAway: '-87.0000,38.5000|-87.0100,38.5100', '30': '-87.3000,38.2000|-87.3100,38.2100',
  };
  const mets = (lines: string[], names: Record<string, string>) =>
    summary(lines, { routeSignatures: lines.map(l => `${l}|${ends[l] ?? '0,0|1,1'}`), lineLongNames: names });
  const filler = many(30).map(n => `F${n}`);
  const live = mets([...filler, 'b186ad35', '84388c1f', 'f093bd8d', 'b245f4bb', 'farAway'],
    { b186ad35: 'Road Fulton Road', '84388c1f': 'Connection East Connection', f093bd8d: 'USI', b245f4bb: '1st Ave', farAway: 'Fulton Express' });
  const next = mets([...filler, '3', '15', '19', '21', '7', '30'],
    { '3': '3 - Fulton Road', '15': 'East Connection', '19': 'USI BLUE', '21': 'USI Loop RED', '7': 'First', '30': 'Lynch' });
  const lost = lostLines(live, next, { start: '20261005', end: '20271231' });
  const byLine = Object.fromEntries(lost.map(l => [l.line, l]));

  it('passes a renamed line whose distinctive words sit within the other name, with a shared end', () => {
    expect(byLine.b186ad35).toEqual({ line: 'b186ad35', text: 'b186ad35 renamed 3 (similar name, same ends)', pass: 'renamed' });
    expect(byLine['84388c1f'].text).toBe('84388c1f renamed 15 (similar name, same ends)');
    expect(byLine.f093bd8d.pass).toBe('renamed');
  });

  it('holds a line with no distinctive word in common, or no end in common', () => {
    // "1st Ave" and "First" share no word; "Fulton Express" shares "fulton" with 3, but no end.
    expect(byLine.b245f4bb).toEqual({ line: 'b245f4bb', text: 'b245f4bb not in the feed' });
    expect(byLine.farAway).toEqual({ line: 'farAway', text: 'farAway not in the feed' });
  });

  it('never ties lines on generic words alone', () => {
    const a = mets([...filler, 'b186ad35'], { b186ad35: 'Route 2 Loop' });
    const b = mets([...filler, '3'], { '3': 'Route 3 Loop' });
    expect(lostLines(a, b, { start: '20261005', end: '20271231' })[0]).toEqual({ line: 'b186ad35', text: 'b186ad35 not in the feed' });
  });
});

// CIV-5439: MBTA's version D lists every route under an all-zero "canonical" calendar (0000000, to 20270403) too. It runs on no
// day, so it never names a line's end: the service that ran last does.
describe('endedServiceByRoute reads the day a service last runs (CIV-5439)', () => {
  const days = (bits: string) => Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d, i) => [d, bits[i]]));
  const cal = (service_id: string, bits: string, start_date: string, end_date: string) => ({ service_id, ...days(bits), start_date, end_date }) as never;
  const canonical = cal('canonical', '0000000', '20261101', '20270403');
  const week = ['20270104', '20270105', '20270106', '20270107', '20270108'];

  it('Boat-F6: the Fall weekday calendar (to 20261231), not the never-running canonical one (to 20270403)', () => {
    const out = endedServiceByRoute({
      calendar: [cal('Boat-F6-Weekday-Fall-26', '1111100', '20261204', '20261231'), canonical],
      calendarDates: [],
      trips: [{ route_id: 'Boat-F6', service_id: 'Boat-F6-Weekday-Fall-26' }, { route_id: 'Boat-F6', service_id: 'canonical' }],
      weekDates: week,
      resuming: {},
    });
    expect(out).toEqual({ 'Boat-F6': { end: '20261231', service: 'Boat-F6-Weekday-Fall-26' } });
  });

  it('CR-Foxboro: its last event day (20261210), not canonical', () => {
    const out = endedServiceByRoute({
      calendar: [cal('Foxboro-Event', '0000000', '20261206', '20261210'), canonical],
      calendarDates: [{ service_id: 'Foxboro-Event', date: '20261206', exception_type: '1' }, { service_id: 'Foxboro-Event', date: '20261210', exception_type: '1' }] as never,
      trips: [{ route_id: 'CR-Foxboro', service_id: 'Foxboro-Event' }, { route_id: 'CR-Foxboro', service_id: 'canonical' }],
      weekDates: week,
      resuming: {},
    });
    expect(out).toEqual({ 'CR-Foxboro': { end: '20261210', service: 'Foxboro-Event' } });
  });

  it('a route whose services run on no day keeps the listed end, as before (no date is made up)', () => {
    const out = endedServiceByRoute({
      calendar: [canonical],
      calendarDates: [],
      trips: [{ route_id: 'ghost', service_id: 'canonical' }],
      weekDates: week,
      resuming: {},
    });
    expect(out).toEqual({ ghost: { end: '20270403', service: 'canonical' } });
  });
});
