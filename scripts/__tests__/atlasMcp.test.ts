import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { formatBranchLabel } from '../../shared/format';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { minutesInShownText } from '../../mcp/atlasData/figures';
import { HOURLY_NOTE, hourlyFrequency, edgeWait, edgeBehindWait, edgeOnlyInCards, waitAboveShown, waitBelowShown, frequencyChanges, parseClock, parseDay, parsePeriod, periodsIn, publicAgencies, useStore } from '../../mcp/atlasData';
import { agencyLabel, withAgency } from '../../mcp/tripData';
import { diskStore } from '../../mcp/diskStore';
import { memoryStore } from '../../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from '../../mcp/answerNotes';
import { startsInWindow, windowHas } from '../../mcp/tools';
import { stopToStopRuns } from '../../pipeline/stopToStop';
import type { GtfsData } from '../../types/gtfs';
import type { StudioBeforeAfterFile } from '../../shared/studioBeforeAfter';
import { agencyShows } from '../../shared/agencyShows';

useStore(diskStore());

describe('Atlas MCP server data (CIV-1650)', () => {
  it('reads days and periods by the shared names', () => {
    expect([parseDay('saturday'), parseDay(undefined), parseDay('nonsense')]).toEqual(['Saturday', 'Weekday', 'Weekday']);
    expect([parsePeriod('Midday'), parsePeriod('AM peak'), parsePeriod('pm_peak'), parsePeriod('lunch')]).toEqual(['midday', 'amPeak', 'pmPeak', null]);
  });

  it('answers only for public agencies', async () => {
    const agencies = await publicAgencies();
    expect(agencies.length).toBeGreaterThan(100);
    expect(agencies.some(a => !agencyShows(a.slug, 'mcp', 'public'))).toBe(false);
  });

  it('lists schedule changes by the shared rule: a move inside a grade is none (Hamilton 44, 30 → 29)', () => {
    const day = (midday: number | null) => ({ headway: { midday }, trips: 0, first: null, last: null, runMinutes: [] });
    const file = { changes: [
      { route: '44', name: null, before: day(30), after: day(29), size: 'small' },
      { route: '1', name: null, before: day(30), after: day(15), size: 'frequency' },
      { route: '2', name: null, before: null, after: day(20), size: 'frequency' },
    ] } as unknown as StudioBeforeAfterFile;
    expect(frequencyChanges(file).map(c => [c.route, c.steps])).toEqual([['2', 8], ['1', 2]]);
  });

  it('reads clock times and names the Atlas periods a window overlaps', () => {
    expect(['10:00', '10 AM', '6 PM', '6:30 pm', '12 AM', 'noon'].map(parseClock)).toEqual([600, 600, 1080, 1110, 0, null]);
    expect(periodsIn(600, 1080)).toEqual(['Midday (9 AM–3 PM)', 'PM peak (3–7 PM)']);
  });

  it('times trips from one stop to a later one, matching a stop by its station, on the day read', () => {
    const day = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
    const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
    const gtfs = {
      routes: [{ route_id: 'r', route_short_name: '9' }],
      trips: [{ trip_id: 't1', route_id: 'r', service_id: 's' }, { trip_id: 't2', route_id: 'r', service_id: 's' }, { trip_id: 'back', route_id: 'r', service_id: 's' }],
      stops: [{ stop_id: 'A1', stop_name: 'A platform', parent_station: 'A' }, { stop_id: 'B', stop_name: 'B' }],
      stopTimes: [st('t1', 'A1', 1, '10:00:00'), st('t1', 'B', 2, '10:30:00'), st('t2', 'A1', 1, '10:20:00'), st('t2', 'B', 2, '10:45:00'), st('back', 'B', 1, '11:00:00'), st('back', 'A1', 2, '11:30:00')],
      calendar: [{ service_id: 's', ...day, start_date: '20260101', end_date: '20271231' }],
      calendarDates: [],
    } as unknown as GtfsData;
    const { runs } = stopToStopRuns(gtfs, new Set(['A']), new Set(['B']), 'Saturday');
    expect(runs.map(r => [r.tripId, r.start, r.minutes]).sort()).toEqual([['t1', 600, 30], ['t2', 620, 25]]);
  });
});

describe('waitBelowShown (#1666)', () => {
  it('flags a wait a grade more frequent than every shown figure', () => {
    expect(waitBelowShown('every 60 min', 10)).toBe(true);
    expect(waitBelowShown('every 30–57 min', 9)).toBe(true);
  });
  it('leaves agreeing figures and same-grade rounding alone', () => {
    expect(waitBelowShown('every 37 min', 36)).toBe(false);
    expect(waitBelowShown('every 15–56 min', 15)).toBe(false);
    expect(waitBelowShown('every 10 min', 12)).toBe(false);
    expect(waitBelowShown('some trips (2), but no regular frequency', 10)).toBe(false);
    expect(waitBelowShown('every 60 min', null)).toBe(false);
  });
});

describe('edgeWait', () => {
  it('marks a wait counted to the period edge', () => {
    expect(edgeWait('every 10 min until 12:59 AM on part of the route', 61)).toBe(true);
    expect(edgeWait('every 10 min', 10)).toBe(false);
    expect(edgeWait('every 5–10 min', 10)).toBe(false);
    expect(edgeWait('every 10 min until 12:59 AM', 10)).toBe(false);
  });
  it('marks a range whose edge only the filter names (#1711: TTC 501 Sunday Late, every 5–10 beside 47)', () => {
    expect(edgeBehindWait('every 5–10 min', 47, 'every 5 min until 1:13 AM')).toBe(true);
    expect(edgeBehindWait('every 5–10 min', 47, undefined)).toBe(false);
    expect(edgeBehindWait('every 5–10 min', 10, 'every 5 min until 1:13 AM')).toBe(false);
  });
  it('Atlas-Internal#1380: names the card\'s edge lines when shown has no figure beside the wait (Guelph 99 weekday Late)', () => {
    const cards = ['every 15 min until 1:03 AM', 'every 15 min until 12:35 AM'];
    expect(edgeOnlyInCards('Irregular', 85, cards)).toBe('every 15 min until 1:03 AM; every 15 min until 12:35 AM');
    expect(edgeOnlyInCards('Irregular', 85, ['every 15 min', 'Irregular'])).toBeNull();
    expect(edgeOnlyInCards('every 15 min until 1:03 AM', 85, cards)).toBeNull();
    expect(edgeOnlyInCards('Irregular', null, cards)).toBeNull();
  });
});

describe('agency labels for trips across agencies', () => {
  it('shortens a name and does not repeat a word', () => {
    expect(agencyLabel('Los Angeles County Metropolitan Transportation Authority (LA Metro)')).toBe('LA Metro');
    expect(agencyLabel('Big Blue Bus (Santa Monica)')).toBe('Big Blue Bus');
    expect(withAgency('LA Metro', 'Metro E Line')).toBe('LA Metro E Line');
    expect(withAgency('Big Blue Bus', 'R10')).toBe('Big Blue Bus R10');
  });
});

describe('time windows that start after midnight (CIV-1840)', () => {
  it('reads 12 AM–3 AM as the late night of the service day (24:00–27:00) as well as the clock hours', () => {
    const w = { start: parseClock('12 AM')!, end: parseClock('3 AM')! };
    expect(w).toEqual({ start: 0, end: 180 });
    expect([100, 1500, 1600, 600, 1700].map(t => windowHas(t, w))).toEqual([true, true, true, false, false]);
    expect(startsInWindow([100, 1500, 1700], w)).toEqual([100, 60]);
  });
  it('leaves daytime windows and windows past midnight as they were', () => {
    expect([700, 1500].map(t => windowHas(t, { start: 600, end: 1080 }))).toEqual([true, false]);
    expect([1380, 1500, 100].map(t => windowHas(t, { start: 1380, end: 1680 }))).toEqual([true, true, false]);
  });
  it('gives the night hours and the Overnight period for 2 AM–6 AM (#1868: RTC Red Line showed only 5–6 AM and no period)', () => {
    expect(periodsIn(parseClock('2 AM')!, parseClock('6 AM')!)).toEqual(['Overnight (2–6 AM)']);
    const night = { '5': 3, '25': 2, '26': 2, '27': 2, '28': 2 };
    const rows = [{ directionId: 0, headsign: 'Downtown', departuresByHour: night, headwayByHour: { '5': 20, '25': 30, '26': 30, '27': 30, '28': 30 } }];
    const red = { key: 'r', name: 'RED LINE', shortName: 'RED LINE', longName: null, mode: 'Bus', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    expect(hourlyFrequency(red, 120, 360)[0].byHour.map(h => [h.hour, h.every])).toEqual([
      ['2–3 AM (after midnight)', 'every 30 min'], ['3–4 AM (after midnight)', 'every 30 min'], ['4–5 AM (after midnight)', 'every 30 min'], ['5–6 AM', 'every 20 min'],
    ]);
  });
  it('names the stop each hourly column reads: the end stop its trips reach (#2025, GO Barrie toward Allandale)', () => {
    const rows = [{ directionId: 0, headsign: 'Allandale Waterfront GO', stopOrder: ['UN', 'AL'], departuresByHour: { '18': 3 }, headwayByHour: { '18': 23 } }];
    const br = { key: 'b', name: 'BR', shortName: 'BR', longName: 'Barrie', mode: 'Commuter rail', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    const endOf = (row: { stopOrder: string[] }) => ({ UN: 'Union Station GO', AL: 'Allandale Waterfront GO' } as Record<string, string>)[row.stopOrder.at(-1)!];
    expect(hourlyFrequency(br, 1080, 1140, endOf as never)[0]).toMatchObject({ towards: 'Allandale Waterfront GO', timesAt: 'Allandale Waterfront GO' });
    expect(hourlyFrequency(br, 1080, 1140)[0]).not.toHaveProperty('timesAt');
  });
  it("reads each hour at the map's stop, the direction's main stretch, where the row serves it (CIV-3513: QM20 to Midtown)", () => {
    // QM20 toward Midtown: the drop-off-only terminal reads every 13 / 15 at 9-11 AM; the main stretch's stop, where riders board,
    // reads every 23 then one trip.
    const main = { refStop: 'UNION', departuresByHour: { 9: 3, 10: 1 }, rows: { hourly: { 9: 23 } } };
    const row = { directionId: 0, headsign: 'Midtown 57 St', stretchRole: 'main', stopOrder: ['BAY', 'UNION', 'E57'], departuresByHour: { '9': 5, '10': 4 }, headwayByHour: { '9': 13, '10': 15 }, stretchMeta: { main, tails: [] } };
    const qm20 = { key: 'q', name: 'QM20', shortName: 'QM20', longName: null, mode: 'Bus', rows: [row] } as unknown as Parameters<typeof hourlyFrequency>[0];
    const names = (id: string) => ({ UNION: 'UNION ST/26 AV', E57: 'E 57 ST/LEXINGTON AV' } as Record<string, string>)[id] ?? null;
    const endOf = () => 'E 57 ST/LEXINGTON AV';
    expect(hourlyFrequency(qm20, 540, 660, endOf as never, names)[0]).toMatchObject({
      timesAt: 'UNION ST/26 AV',
      byHour: [{ hour: '9–10 AM', every: 'every 23 min' }, { hour: '10–11 AM', every: 'some trips (1), but no regular frequency' }],
    });
    // CIV-4882: the MCP reads a row as the route card does (readCardAtMapStop): a main row reads its stretch's stop, and a
    // variant (no stretch) keeps its own end-stop reading.
    const variant = { ...row, stretchRole: undefined, stopOrder: ['BAY', 'E57'] };
    const own = hourlyFrequency({ ...qm20, rows: [variant] } as typeof qm20, 540, 660, endOf as never, names)[0];
    expect(own).toMatchObject({ timesAt: 'E 57 ST/LEXINGTON AV' });
    expect(own.byHour.map(h => h.every)).toEqual(['every 13 min', 'every 15 min']);
  });
  it('names every destination whose trips pass a shared main stretch stop, with the figures unchanged (CIV-3736: OC Transpo 40)', () => {
    // Toward Greenboro, the card's main row is the short Elmvale pattern; the main stretch's stop (ST-LAURENT / BELFAST) reads
    // every 15 over Elmvale and Greenboro trips together, so the column can't be called "towards Elmvale" alone.
    const main = { refStop: '347', departuresByHour: { 6: 4, 7: 4, 8: 4 }, rows: { hourly: { 6: 15, 7: 15, 8: 15 } } };
    const meta = { main, tails: [] };
    const elmvale = { directionId: 1, headsign: 'Elmvale', stretchRole: 'main', stopOrder: ['SL', '347', 'EL'], departuresByHour: { '6': 1 }, headwayByHour: { '6': 15, '7': null, '8': null }, stretchMeta: meta };
    const greenboro = { directionId: 1, headsign: 'Greenboro', stretchRole: 'tail', stopOrder: ['SL', '347', 'GB'], departuresByHour: { '6': 3, '7': 3, '8': 4 }, headwayByHour: { '6': 23, '7': 15, '8': 15 }, stretchMeta: { tails: [] } };
    const r40 = { key: 'o', name: '40', shortName: '40', longName: null, mode: 'Bus', rows: [greenboro, elmvale] } as unknown as Parameters<typeof hourlyFrequency>[0];
    const names = (id: string) => ({ '347': 'ST-LAURENT / BELFAST' } as Record<string, string>)[id] ?? null;
    const endOf = (row: { stopOrder: string[] }) => ({ EL: 'ELMVALE A', GB: 'GREENBORO C' } as Record<string, string>)[row.stopOrder.at(-1)!];
    const cols = hourlyFrequency(r40, 360, 540, endOf as never, names);
    const shared = cols.find(c => c.timesAt === 'ST-LAURENT / BELFAST')!;
    expect(shared.towards).toBe('Elmvale or Greenboro');
    expect(shared.byHour.map(h => h.every)).toEqual(['every 15 min', 'every 15 min', 'every 15 min']);
    // The Greenboro column, read at its own end stop, keeps its own name and figures.
    expect(cols.find(c => c.timesAt === 'GREENBORO C')).toMatchObject({ towards: 'Greenboro', byHour: [{ every: 'every 23 min' }, { every: 'every 15 min' }, { every: 'every 15 min' }] });
    expect(HOURLY_NOTE).toMatch(/the column counts all their trips and its towards names each of them/);
  });
  it('names a shared column\'s stretch by its ends and gives each branch\'s own frequency (CIV-4251, #2202: TTC 504)', () => {
    // Two branches share A..C and split after C; the column at the stretch stop B counts both (every 5), each runs every 10.
    // Each branch's own figure is its tail's (the stretch beyond the split, read at the tail's stop), not its row's headwayByHour.
    const main = { refStop: 'B', departuresByHour: { 7: 12 }, rows: { hourly: { 7: 5 } } };
    const meta = { main, tails: [{ refStop: 'R', rows: { hourly: { 7: 10 } } }, { refStop: 'D', rows: { hourly: { 7: 11 } } }] };
    const ron = { directionId: 1, headsign: 'Roncesvalles', stretchRole: 'main', stopOrder: ['A', 'B', 'C', 'R'], departuresByHour: { '7': 6 }, headwayByHour: { '7': 5 }, stretchMeta: meta };
    const dun = { directionId: 1, headsign: 'Dundas West', stretchRole: 'tail', stretchIndex: 1, stopOrder: ['A', 'B', 'C', 'D'], departuresByHour: { '7': 6 }, headwayByHour: { '7': 11 }, stretchMeta: meta };
    const r504 = { key: 't', name: '504', shortName: '504', longName: null, mode: 'Tram', rows: [ron, dun] } as unknown as Parameters<typeof hourlyFrequency>[0];
    const names = (id: string) => ({ A: 'Parliament St', B: 'Church St', C: 'Dufferin St', R: 'Roncesvalles', D: 'Dundas West' } as Record<string, string>)[id] ?? null;
    const endOf = (row: { stopOrder: string[] }) => names(row.stopOrder.at(-1)!);
    const shared = hourlyFrequency(r504, 420, 480, endOf as never, names).find(c => c.timesAt === 'Church St')!;
    expect(shared).toMatchObject({ towards: 'Roncesvalles or Dundas West', sharedStretch: 'Parliament St and Dufferin St' });
    expect(shared.byHour).toEqual([{ hour: '7–8 AM', every: 'every 5 min', eachBranch: 'Roncesvalles every 10 min and Dundas West every 11 min' }]);
    expect(HOURLY_NOTE).toMatch(/sharedStretch names the stretch all those branches run, by its first and last stops/);
  });
  it('reads each branch\'s own figure from its own row\'s tail, never a figure read at the shared stop (Atlas-Internal#1565: TTC 504 to Broadview)', () => {
    // As published: each row carries the direction's tails, with rows.hourly only on its own tail, and a tail row's headwayByHour
    // read at the shared stop. The column row's tails gave Broadview no figure, so it read every 4 beside the card's every 10.
    const tails = (own: string, h: number) => ['R', 'D'].map(id => ({ refStop: id, ...(id === own ? { rows: { hourly: { 12: h } } } : {}) }));
    const main = { refStop: 'B', departuresByHour: { 12: 12 }, rows: { hourly: { 12: 5 } } };
    const ron = { directionId: 1, headsign: 'Roncesvalles', stretchRole: 'main', stopOrder: ['A', 'B', 'C', 'R'], departuresByHour: { '12': 12 }, headwayByHour: { '12': 5 }, stretchMeta: { main, tails: tails('R', 5) } };
    const dun = { directionId: 1, headsign: 'Dundas West', stretchRole: 'tail', stretchIndex: 1, stopOrder: ['A', 'B', 'C', 'D'], departuresByHour: { '12': 6 }, headwayByHour: { '12': 4 }, stretchMeta: { main, tails: tails('D', 10) } };
    const r504 = { key: 't', name: '504', shortName: '504', longName: null, mode: 'Tram', rows: [ron, dun] } as unknown as Parameters<typeof hourlyFrequency>[0];
    const names = (id: string) => ({ A: 'Parliament St', B: 'Church St', C: 'Dufferin St', R: 'Roncesvalles', D: 'Dundas West' } as Record<string, string>)[id] ?? null;
    const endOf = (row: { stopOrder: string[] }) => names(row.stopOrder.at(-1)!);
    const shared = hourlyFrequency(r504, 720, 780, endOf as never, names).find(c => c.timesAt === 'Church St')!;
    expect(shared.byHour).toEqual([{ hour: '12–1 PM', every: 'every 5 min', eachBranch: 'Roncesvalles every 5 min and Dundas West every 10 min' }]);
  });
  it("lists a shared stop's column once when two branches are read there (#2126: GO Barrie north at Maple GO)", () => {
    const main = { refStop: 'MP', departuresByHour: { 17: 4 }, rows: { hourly: { 17: 15 } } };
    const meta = { main, tails: [] };
    const allandale = { directionId: 0, headsign: 'Allandale', stretchRole: 'main', stopOrder: ['UN', 'MP', 'AL'], departuresByHour: { '17': 4 }, headwayByHour: { '17': 15 }, stretchMeta: meta };
    const aurora = { directionId: 0, headsign: 'Aurora', stretchRole: 'main', stopOrder: ['UN', 'MP', 'AU'], departuresByHour: { '17': 4 }, headwayByHour: { '17': 15 }, stretchMeta: meta };
    const br = { key: 'g', name: 'BR', shortName: 'BR', longName: null, mode: 'Rail', rows: [allandale, aurora] } as unknown as Parameters<typeof hourlyFrequency>[0];
    const names = (id: string) => ({ MP: 'Maple GO' } as Record<string, string>)[id] ?? null;
    const endOf = (row: { stopOrder: string[] }) => ({ AL: 'Allandale Waterfront GO', AU: 'Aurora GO' } as Record<string, string>)[row.stopOrder.at(-1)!];
    const cols = hourlyFrequency(br, 1020, 1080, endOf as never, names);
    expect(cols.filter(c => c.timesAt === 'Maple GO')).toHaveLength(1);
    expect(cols[0].towards).toMatch(/Allandale.* or .*Aurora|Aurora.* or .*Allandale/);
  });
  it('tells the model the stop each column is measured at, as hourlyFrequency reads it (CIV-3672)', () => {
    // The reading above: the map's stop first, the end stop only for a branch without one. The note must say the same.
    expect(HOURLY_NOTE).toMatch(/measured at the same stop as the map \(timesAt\)/);
    expect(HOURLY_NOTE).toMatch(/or the branch's end stop where it has none/);
    expect(HOURLY_NOTE).not.toMatch(/reach its end stop/);
    const tools = readFileSync(resolve(__dirname, '../../mcp/tools.ts'), 'utf8');
    expect(tools).toContain('hourlyNote: data.HOURLY_NOTE');
  });
});

describe('tool annotations (CIV-1854: every directory asks for a title and readOnlyHint)', () => {
  it('marks every tool read-only, with a title', async () => {
    const { TOOLS } = await import('../../mcp/tools');
    for (const t of TOOLS) {
      expect(t.title, t.name).not.toBe(t.name);
      expect(t.annotations).toMatchObject({ title: t.title, readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    }
  });
});

describe('hourly figures by branch (CIV-1840)', () => {
  const row = (directionId: number, headsign: string, variant: string, by: Record<string, number>, hours: Record<string, number | null>) => ({ directionId, headsign, routeVariant: variant, departuresByHour: by, headwayByHour: hours });
  const north = (variant: string) => row(1, 'Wilson', variant, { '8': 6, '9': 6 }, { '8': 10, '9': 10 });
  const rows = [
    row(0, 'Exhibition (Dufferin Gate)', 'a', { '8': 4, '9': 4 }, { '8': 15, '9': 15 }),
    row(0, "Exhibition (Princes' Gates)", 'b', { '8': 2, '9': 2 }, { '8': 30, '9': 30 }),
    north('from Dufferin Gate Loop'), north("from Princes' Gates Loop"),
  ];
  const r = { key: '29', name: '29', shortName: '29', longName: 'Dufferin', mode: 'Bus', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
  const endOf = (x: { directionId?: unknown; headsign?: unknown }) => (x.directionId === 1 ? 'Wilson Station' : String(x.headsign));

  it('shows branches that end at the same stop and read the same as one column', () => {
    expect(hourlyFrequency(r, 480, 600, endOf as never).map(c => c.towards)).toEqual(['Exhibition (Dufferin Gate) a', "Exhibition (Princes' Gates) b", 'Wilson']);
  });
  it('keeps every column when the ends are not known', () => {
    expect(hourlyFrequency(r, 480, 600).length).toBe(4);
  });
  it('keeps a branch that runs mostly in the window, after the day\'s columns (#1714: TTC 501 Sunday to Long Branch)', () => {
    const day = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [String(i + 6), 14]));
    const late = { '22': 4, '23': 6, '24': 6, '25': 6, '26': 1 };
    const rows = [
      { directionId: 1, headsign: 'Humber', departuresByHour: day, headwayByHour: { '23': null, '24': null } },
      { directionId: 1, headsign: 'Long Branch', departuresByHour: late, headwayByHour: { '23': 10, '24': 10 } },
    ];
    const r501 = { key: '501', name: '501', shortName: '501', longName: 'Queen', mode: 'Streetcar', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    expect(hourlyFrequency(r501, 23 * 60, 25 * 60).map(c => c.towards)).toEqual(['Humber', 'Long Branch']);
    expect(hourlyFrequency(r501, 8 * 60, 10 * 60).map(c => c.towards)).toEqual(['Humber']);
  });
  it('names each column as the cards name the branch, without a leading direction (#2178: Foothill 699)', () => {
    const day = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 6), 3]));
    const rows = [
      { directionId: 0, headsign: 'East: Montclair Transit Center', departuresByHour: day, headwayByHour: {} },
      { directionId: 1, headsign: 'West: Downtown Los Angeles', departuresByHour: day, headwayByHour: {} },
    ];
    const r699 = { key: '699', name: '699', shortName: '699', longName: 'Montclair - Fairplex - Downtown LA Express', mode: 'Bus', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    const towards = hourlyFrequency(r699, 8 * 60, 10 * 60).map(c => c.towards);
    expect(towards).toEqual(['Montclair Transit Center', 'Downtown Los Angeles']);
    expect(towards).toEqual(rows.map(x => formatBranchLabel(x.headsign, '699', r699.longName ?? '').replace(/^to /, '')));
  });
  it('gives every branch with a trip in the window a column, and an hour with a lone trip says so (#1788: RTD 31 weekday 3-7 PM)', () => {
    const allDay = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [String(i + 5), 6]));
    const tenAll = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [String(i + 5), 10]));
    const rows = [
      { directionId: 0, headsign: 'Westminster Stn / 71st Ave', departuresByHour: allDay, headwayByHour: tenAll },
      { directionId: 0, headsign: 'Front Range Community College', departuresByHour: { '6': 1, '7': 1, '15': 1, '16': 1, '17': 1, '20': 1, '21': 1, '22': 1, '23': 1, '24': 1, '25': 1 }, headwayByHour: { '15': null, '16': null, '17': null, '18': null } },
      { directionId: 0, headsign: '106th&Melody', departuresByHour: { '6': 1, '7': 1, '8': 1, '9': 1, '10': 1, '11': 1, '12': 1, '17': 1, '18': 1 }, headwayByHour: { '15': null, '16': null, '17': null, '18': null } },
    ];
    const r31 = { key: '31', name: '31', shortName: '31', longName: 'Federal Blvd', mode: 'Bus', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    const out = hourlyFrequency(r31, 15 * 60, 19 * 60);
    expect(out.map(c => c.towards)).toEqual(['Westminster Stn / 71st Ave', 'Front Range Community College', '106th&Melody']);
    expect(out[1].byHour.map(h => h.every)).toEqual(['some trips (1), but no regular frequency', 'some trips (1), but no regular frequency', 'some trips (1), but no regular frequency', 'no trips']);
    expect(out[2].byHour.map(h => h.every)).toEqual(['no trips', 'no trips', 'some trips (1), but no regular frequency', 'some trips (1), but no regular frequency']);
  });
  it('leaves out a column with no trips in the window when another passes its end stop then (#1714 part 2)', () => {
    const rows = [
      { directionId: 1, headsign: 'Humber', stopOrder: ['neville', 'yonge', 'humber'], departuresByHour: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [String(i + 6), 14])), headwayByHour: { '20': 10, '23': null, '24': null } },
      { directionId: 1, headsign: 'Long Branch', stopOrder: ['neville', 'yonge', 'humber', 'longbranch'], departuresByHour: { '22': 4, '23': 6, '24': 6 }, headwayByHour: { '20': null, '23': 10, '24': 10 } },
    ];
    const r501 = { key: '501', name: '501', shortName: '501', longName: 'Queen', mode: 'Streetcar', rows } as unknown as Parameters<typeof hourlyFrequency>[0];
    expect(hourlyFrequency(r501, 23 * 60, 25 * 60).map(c => c.towards)).toEqual(['Long Branch']);
    // Where it runs in the window, it keeps its column.
    expect(hourlyFrequency(r501, 20 * 60, 25 * 60).map(c => c.towards)).toEqual(['Humber', 'Long Branch']);
  });
});

/**
 * CIV-7346: the TTC's schedule for the Live tests, never the route files a checkout happens to hold: with a release in
 * tmp/agency-pages-cache the TTC's 29 is in the schedule, so three of these tests failed on the Mac and passed in the cloud. None by default.
 */
const useTtcSchedule = async (...routes: string[]) => {
  const disk = diskStore(), row = (route: string) => ({ geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] as never }, properties: { routeId: route, routeShortName: route, routeType: 3, day: 'Weekday', directionId: 0, headway: 10, headsign: 'Downtown', headwayByPeriod: { midday: 10 } } });
  useStore(memoryStore({ catalog: await disk.catalog(), meta: Object.fromEntries(await disk.meta()), files: routes.length ? { ttc: routes.map(row) } : {} }));
};

describe('Live tools (CIV-1860)', () => {
  beforeEach(() => useTtcSchedule());
  afterAll(() => { useStore(diskStore()); });
  it('with the TTC\'s schedule at hand: its 29 runs but has no figures, and its recorder keeps every route, so none is listed as unranked', async () => {
    await useTtcSchedule('29', '504');
    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    useLiveReader({
      manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-12-04', to: '2026-12-11' }, lastWeek: null, routes: ['504'] } : null),
      ranking: async () => ({ generatedAt: 'x', covered: ['504'], held: [], routes: [{ route: '504', titleLabel: '504 King', lateShare: 0.07, lateN: 3000, lateLastWeek: null, bunchingShare: 0.3, bunchedShare: 0.2, gappedShare: 0.1, deliveredShare: 0.98 }] }),
      route: async () => null,
      coverage: async () => ({ slug: 'ttc', feeds: ['vehicle positions'], routes: ['504', '7'], firstDay: '2026-10-19', lastDay: '2026-12-11', daysRecorded: 52, recordingNow: true }),
    } as never);
    const r29 = await handlers.route_reliability({ agency: 'TTC', route: '29' }) as Record<string, unknown>;
    expect(r29.note).toBe(MCP_ANSWER_NOTES.noLiveRoute('29'));
    expect(r29).not.toHaveProperty('routesWithFigures');
    expect(await handlers.route_reliability({ agency: 'TTC' })).not.toHaveProperty('recordedNotRanked');
    useLiveReader(publishedLiveReader);
  });
  it('say plainly when an agency has no Live recordings, and which routes have figures', async () => {
    const { useLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    useLiveReader({ manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-11-10', to: '2026-11-16' }, lastWeek: null, routes: ['504', '510'] } : null), ranking: async () => null, route: async () => null, coverage: async () => null });
    const none = await handlers.route_reliability({ agency: 'OC Transpo', route: '1' }) as { live: null; note: string };
    expect(none.live).toBeNull();
    expect(none.note).toBe(MCP_ANSWER_NOTES.liveNotRecorded({ name: 'OC Transpo (Ottawa)' }));
    const other = await handlers.route_bunching({ agency: 'TTC', route: '29' }) as { routesWithFigures: string[] };
    expect(other.routesWithFigures).toEqual(['504', '510']);
    await expect(handlers.route_reliability({ agency: 'TTC', route: '504', period: 'Noonish' })).rejects.toThrow(/Part of the day/);
  });

  it('#2319 (CIV-4542): the ranking lists every route late more often than last week, so "the only one" is never a guess', async () => {
    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const row = (route: string, lateShare: number | null, lateLastWeek: number | null) => ({ route, titleLabel: route, lateShare, lateN: 2000, lateLastWeek, bunchingShare: 0.1, bunchedShare: 0.05, gappedShare: 0.05, deliveredShare: 0.99 });
    useLiveReader({
      manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-11-10', to: '2026-11-16' }, lastWeek: { from: '2026-11-03', to: '2026-11-09' }, routes: ['512', '511', '510', '504'] } : null),
      ranking: async () => ({ generatedAt: 'x', covered: ['512', '511', '510', '504'], held: [], routes: [row('512', 0.09, 0.082), row('511', 0.107, 0.106), row('510', 0.018, 0.034), row('504', 0.07, null)] }),
      route: async () => null, coverage: async () => null,
    } as never);
    const r = await handlers.route_reliability({ agency: 'TTC' }) as Record<string, unknown>;
    expect(r.lateMoreThanLastWeek).toEqual(['511', '512']);
    expect(r.lateMoreThanLastWeekNote).toBe(MCP_ANSWER_NOTES.lateMoreThanLastWeek);
    useLiveReader(publishedLiveReader);
  });
  it('Atlas-Internal#1560: routes Live records but cannot rank are named with the reason', async () => {
    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const row = (route: string) => ({ route, titleLabel: route, lateShare: 0.05, lateN: 2000, lateLastWeek: 0.05, bunchingShare: 0.1, bunchedShare: 0.05, gappedShare: 0.05, deliveredShare: 0.99 });
    useLiveReader({
      manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-12-04', to: '2026-12-11' }, lastWeek: { from: '2026-11-27', to: '2026-12-04' }, routes: ['504', '505'] } : null),
      ranking: async () => ({ generatedAt: 'x', covered: ['504', '505'], held: [{ route: '509' }], routes: [row('504'), row('505')] }),
      route: async () => null,
      coverage: async () => ({ slug: 'ttc', feeds: ['vehicle positions'], routes: ['504', '505', '509', '7', '25'], firstDay: '2026-10-19', lastDay: '2026-12-11', daysRecorded: 52, recordingNow: true }),
    } as never);
    const r = await handlers.route_reliability({ agency: 'TTC' }) as Record<string, unknown>;
    expect(r.recordedNotRanked).toEqual(['7', '25']);
    expect(r.recordedNotRankedNote).toBe(MCP_ANSWER_NOTES.recordedNotRanked(2));
    useLiveReader({ manifest: async () => ({ agency: 'ttc', thisWeek: { from: 'a', to: 'b' }, lastWeek: { from: 'a', to: 'b' }, routes: ['504'] }), ranking: async () => ({ generatedAt: 'x', covered: ['504'], held: [], routes: [row('504')] }), route: async () => null, coverage: async () => null } as never);
    expect((await handlers.route_reliability({ agency: 'TTC' }) as Record<string, unknown>).recordedNotRanked).toBeUndefined();
    useLiveReader(publishedLiveReader);
  });
  it('Atlas-Internal#1560: recorded routes the ranking neither lists nor holds are the unranked ones', async () => {
    const { recordedNotRanked } = await import('../../mcp/liveTools');
    expect(recordedNotRanked(['SL1', 'SL2', '23', '57'], ['SL1', '23'])).toEqual(['SL2', '57']);
    expect(recordedNotRanked(['SL1', '23'], ['SL1', '23'])).toEqual([]);
  });
  it('#2320 (CIV-4540): one route\'s late stops from every part of the day come in one list, most delayed first', async () => {
    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const stop = (stopId: string, name: string, typicalDelayMin: number) => ({ stopId, name, direction: 'To Division Street', lateShare: 0.05, typicalDelayMin, departures: 100 });
    const band = (lateStops: unknown[]) => ({ thisWeek: null, lastWeek: null, lateStops });
    useLiveReader({
      manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-11-10', to: '2026-11-16' }, lastWeek: null, routes: ['504'] } : null),
      ranking: async () => null,
      route: async () => ({ routeTitle: '504 King', reliability: { directions: {}, weeksComparable: false, bands: {
        all: band([stop('1', 'Division / Colborne', 0.9), stop('2', 'Division / Pine', 0.7)]),
        midday: band([stop('3', 'Stuart / George', 1.7), stop('1', 'Division / Colborne', 1.1)]),
      } } }),
      coverage: async () => null,
    } as never);
    const r = await handlers.route_reliability({ agency: 'TTC', route: '504' }) as { lateStopsEveryPart: Array<{ name: string; mostDelayMin: number; partsOfDay: string[] }>; lateStopsNote: string };
    expect(r.lateStopsEveryPart.map(x => [x.name, x.mostDelayMin, x.partsOfDay.length])).toEqual([['Stuart / George', 1.7, 1], ['Division / Colborne', 1.1, 2], ['Division / Pine', 0.7, 1]]);
    expect(r.lateStopsNote).toBe(MCP_ANSWER_NOTES.lateStopsEveryPart);
    // Atlas-Internal#1559: a call for one part of the day still joins every part's late stops.
    const one = await handlers.route_reliability({ agency: 'TTC', route: '504', period: 'midday' }) as typeof r & { byPartOfDay: Record<string, unknown> };
    expect(Object.keys(one.byPartOfDay)).toHaveLength(1);
    expect(one.lateStopsEveryPart.map(x => [x.name, x.partsOfDay.length])).toEqual([['Stuart / George', 1], ['Division / Colborne', 2], ['Division / Pine', 1]]);
    useLiveReader(publishedLiveReader);
  });
  it('#2332: a recorded route the quality check holds back says so, with its reason, never "not one of them"', async () => {
    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    const reason = 'Buses are replacing its streetcars between Spadina Avenue and Union Station until December 19, and the schedule Atlas compares with doesn’t show the change. Its delays cannot be measured against the schedule.';
    useLiveReader({
      manifest: async slug => (slug === 'ttc' ? { agency: 'ttc', thisWeek: { from: '2026-11-10', to: '2026-11-16' }, lastWeek: null, routes: ['504'] } : null),
      ranking: async () => ({ generatedAt: 'x', covered: ['504'], held: [{ route: '509', reason }, { route: '505' }], routes: [{ route: '504', titleLabel: '504 King', lateShare: 0.07, lateN: 3000, lateLastWeek: null, bunchingShare: 0.3, bunchedShare: 0.2, gappedShare: 0.1, deliveredShare: 0.98 }] }),
      route: async () => null, coverage: async () => null,
    });
    const r509 = await handlers.route_reliability({ agency: 'TTC', route: '509' }) as Record<string, unknown>;
    expect(r509).toMatchObject({ route: '509', live: null, held: true, note: reason });
    expect(r509).not.toHaveProperty('routesWithFigures');
    const r505 = await handlers.route_bunching({ agency: 'TTC', route: '505' }) as Record<string, unknown>;
    expect(r505).toMatchObject({ route: '505', held: true });
    expect(String(r505.note ?? '')).not.toMatch(/not one of/);
    const net = await handlers.route_reliability({ agency: 'TTC' }) as { held: unknown[] };
    expect(net.held).toEqual([{ route: '509', reason }, { route: '505' }]);
    // A route Live doesn't record at all still lists the routes with figures, and says Live doesn't record it (#2305, CIV-4500).
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const r29 = await handlers.route_reliability({ agency: 'TTC', route: '29' }) as { note: string; routesWithFigures: string[] };
    expect(r29.routesWithFigures).toEqual(['504']);
    expect(r29.note).toBe(MCP_ANSWER_NOTES.liveRoutesOnly({ name: 'Toronto Transit Commission' }, '29'));
    expect(r29.note).toMatch(/doesn't record "29"/);
    useLiveReader(publishedLiveReader);
  });
});

describe('Live files in the private bucket (CIV-1860)', () => {
  beforeEach(() => useTtcSchedule());
  afterAll(() => { useStore(diskStore()); });
  const week = (healthy: number) => ({ days: 7, dates: ['2026-11-10', '2026-11-16'], healthyDates: Array.from({ length: healthy }, (_, i) => `2026-11-1${i}`), late: null, tripTime: null, extraWait: null, bunching: null, delivered: null });

  it('reads the files the builder writes, only for agencies the index lists', async () => {
    const { splitLiveReader, liveSplitPaths, liveIndexPath, useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    const files = new Map<string, unknown>([
      [liveIndexPath, { generatedAt: 'x', agencies: { ttc: { figures: true, routes: 1 } } }],
      [liveSplitPaths.manifest('ttc'), { agency: 'ttc', thisWeek: { from: '2026-11-10', to: '2026-11-16' }, lastWeek: null, routes: ['504'] }],
      [liveSplitPaths.ranking('ttc'), { generatedAt: 'x', covered: ['504'], held: [], routes: [{ route: '504', titleLabel: '504 King', lateShare: 0.073, lateN: 3377, lateLastWeek: 0.08, bunchingShare: 0.39, bunchedShare: 0.3, gappedShare: 0.09, deliveredShare: 0.989 }] }],
      // Left from an older run but no longer listed in the index: never served.
      [liveSplitPaths.manifest('hamilton'), { agency: 'hamilton', thisWeek: null, lastWeek: null, routes: ['1'] }],
    ]);
    useLiveReader(splitLiveReader(async p => files.get(p) ?? null));
    const r = await handlers.route_reliability({ agency: 'TTC' }) as { routes: Array<{ route: string; lateShare: number }> };
    expect(r.routes).toEqual([expect.objectContaining({ route: '504', lateShare: 0.073 })]);
    const h = await handlers.route_reliability({ agency: 'Hamilton', route: '1' }) as { live: null };
    expect(h.live).toBeNull();
    useLiveReader(publishedLiveReader);
  });

  it('states the limits until a route has enough good days, then switches figures on', async () => {
    const { liveFiguresReady, liveCoverage, coverageLimits } = await import('../../shared/liveCoverage');
    const { LIVE_MIN_DAYS_TO_SHOW } = await import('../../shared/rules/live');
    const v3 = (n: number) => ({ schema: 3, weekly: { minHealthyDays: LIVE_MIN_DAYS_TO_SHOW, health: [], thisWeek: week(n), lastWeek: week(0), comparable: false } }) as never;
    expect(liveFiguresReady(v3(LIVE_MIN_DAYS_TO_SHOW - 1), 'ttc::501')).toBe(false);
    expect(liveFiguresReady(v3(LIVE_MIN_DAYS_TO_SHOW), 'ttc::501')).toBe(true);
    const c = liveCoverage('kingston', new Map([['2026-11-15', 1440], ['2026-11-16', 1440], ['2026-11-17', 1440]]), '2026-11-18');
    const before = coverageLimits(c, 0, '2026-11-18'); // pinned: the earliest-figures day depends on today
    expect(before.join(' ')).toMatch(/3 service days of recordings kept, 2026-11-15 to 2026-11-17/);
    expect(before.join(' ')).toMatch(new RegExp(`at least ${LIVE_MIN_DAYS_TO_SHOW} good days`));
    expect(before.join(' ')).toMatch(new RegExp(`earliest figures are on 2026-11-${15 + LIVE_MIN_DAYS_TO_SHOW + 1}`));
    expect(coverageLimits(c, 5).join(' ')).not.toMatch(/No figures yet/);
    // Only near-full days count (CIV-1907: Hamilton's partial first day was counted): a partial first day and today's day
    // so far are kept dates but not recorded days.
    const partial = liveCoverage('hamilton', new Map([['2026-11-18', 467], ['2026-11-19', 1420], ['2026-11-20', 1338], ['2026-11-21', 900]]), '2026-11-21');
    expect([partial.firstDay, partial.lastDay, partial.daysRecorded]).toEqual(['2026-11-18', '2026-11-21', 2]);

    const { useLiveReader, publishedLiveReader } = await import('../../mcp/liveData');
    const { handlers } = await import('../../mcp/tools');
    useLiveReader({ manifest: async () => null, ranking: async () => null, route: async () => null, coverage: async slug => (slug === 'kingston' ? c : null) });
    const k = await handlers.route_reliability({ agency: 'Kingston Transit', route: '501' }) as { live: null; note: string; limits: string[] };
    expect(k.live).toBeNull();
    expect(k.note).toBe(MCP_ANSWER_NOTES.liveNoFiguresYet({ name: 'Kingston Transit' }));
    expect(k.limits.join(' ')).toMatch(/No figures yet/);
    useLiveReader(publishedLiveReader);
  });

  it('the builder prints counts only: no agency, route or figure in its log lines', () => {
    const src = readFileSync(resolve(__dirname, '../../mcp/releaseLivePrivate.ts'), 'utf8');
    const logs = src.match(/console\.(log|error|warn)\([^;]*\);/g) ?? [];
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) expect(line).not.toMatch(/\$\{(slug|route|coverage|built|manifest|summary|title|e)\b/);
    expect(src).not.toMatch(/stdio:\s*'inherit'/);
  });
});

// #1773: routes_near found no stop for STM's hyphenated and accented station names.
describe('stops a place names (#1773)', () => {
  it('reads hyphens and accents in stop names the way the place is read', async () => {
    const { stopsNamed } = await import('../../mcp/atlasData');
    const { placeParts } = await import('../../shared/stopNameText');
    const stops = [{ name: 'Station Lionel-Groulx' }, { name: 'Station Guy-Concordia' }, { name: 'YUL Aéroport Montréal-Trudeau' }, { name: 'Georges-Vanier / Lionel-Groulx' }];
    const names = (place: string) => stopsNamed(stops, placeParts(place)).map(s => s.name);
    expect(names('Station Lionel-Groulx')).toEqual(['Station Lionel-Groulx']);
    expect(names('Lionel-Groulx')).toEqual(['Station Lionel-Groulx', 'Georges-Vanier / Lionel-Groulx']);
    expect(names('Station Guy-Concordia')).toEqual(['Station Guy-Concordia']);
    expect(names('YUL Aeroport Montreal-Trudeau')).toEqual(['YUL Aéroport Montréal-Trudeau']);
    expect(names('Aéroport Montréal')).toEqual(['YUL Aéroport Montréal-Trudeau']);
  });
});

// CIV-4721: "Cedarvale Station Bay 7" found no stop; the TTC names it "Cedarvale Station at Bus Bay 7".
describe('a place typed without the stop name\'s small words (CIV-4721)', () => {
  it('finds the stop whose name holds every word typed, when no name holds the phrase', async () => {
    const { stopsNamed } = await import('../../mcp/atlasData');
    const { placeParts } = await import('../../shared/stopNameText');
    const stops = [{ name: 'Cedarvale Station at Bus Bay 7' }, { name: 'Cedarvale Station at Bus Bay 17' }, { name: 'Cedarvale Station - Southbound Platform' }];
    const names = (place: string) => stopsNamed(stops, placeParts(place)).map(s => s.name);
    expect(names('Cedarvale Station Bay 7')).toEqual(['Cedarvale Station at Bus Bay 7']);
    expect(names('Cedarvale Station')).toHaveLength(3); // a phrase that matches keeps every stop it matched
    expect(names('Cedarvale Bay 9')).toEqual([]);
  });
});

// #2242 (CIV-4380): routes_near MBTA "Harvard" seeded from Harvard St and Harvard Ave stops, not Harvard station.
describe('a place that is a stop\'s whole name (#2242)', () => {
  it('reads only the stops named exactly the place, and every stop holding it otherwise', async () => {
    const { stopsNamed, wholeNameFirst } = await import('../../mcp/atlasData/stopsNear');
    const { placeParts } = await import('../../shared/stopNameText');
    const stops = [{ name: 'Harvard' }, { name: 'Harvard St @ Beacon St' }, { name: 'Harvard Ave @ Brighton Ave' }, { name: 'Harvard' }, { name: 'Central' }];
    const seeds = (place: string) => wholeNameFirst(stopsNamed(stops, placeParts(place)), place).map(s => s.name);
    expect(seeds('Harvard')).toEqual(['Harvard', 'Harvard']);
    expect(seeds('harvard')).toEqual(['Harvard', 'Harvard']);
    expect(seeds('Harvard St')).toEqual(['Harvard St @ Beacon St']);
    expect(seeds('Harvard Ave')).toEqual(['Harvard Ave @ Brighton Ave']);
  });
});

describe('route lookup (CIV-1864)', () => {
  it('uses the map search rule after exact names and lines: leading zeros, numbers, names, rail first', async () => {
    const { findRoute } = await import('../../mcp/atlasData');
    const r = (shortName: string, longName: string | null, mode = 'Bus') => ({ shortName, name: shortName, longName, mode });
    const routes = [r('01', 'King'), r('10', 'B-Line Express'), r('60', 'Blue Island'), r('Blue', 'Blue Line', 'Subway'), r('105', 'Kingsway')];
    expect(findRoute(routes, '1')?.shortName).toBe('01');
    expect(findRoute(routes, 'blue')?.shortName).toBe('Blue');
    expect(findRoute(routes, 'b-line')?.shortName).toBe('10');
    expect(findRoute(routes, 'kingsway')?.shortName).toBe('105');
    expect(findRoute(routes, 'zzz')).toBeNull();
  });

  // CIV-2025: the rail tie-break is removed for the dry run; if it proves protective it is restored and goes to Ryan.
  it.skip('among exact names, takes a short-name match, then rail before bus (#1623, GO "Lakeshore West")', async () => {
    const { findRoute } = await import('../../mcp/atlasData');
    const r = (shortName: string, longName: string | null, mode = 'Bus') => ({ shortName, name: shortName, longName, mode });
    const period = (shown: string) => ({ shown });
    const nightOnly = { amPeak: period('no service'), midday: period('no service'), pmPeak: period('no service'), evening: period('no service'), late: period('some trips'), overnight: period('every 30 min') };
    const allDay = { ...nightOnly, amPeak: period('every 5 min'), midday: period('every 5 min') };
    const routes = [r('18', 'Lakeshore West'), r('LW', 'Lakeshore West', 'Commuter rail'), r('LE', 'Lakeshore East', 'Commuter rail'), { ...r('304', 'King', 'Streetcar'), figures: nightOnly }, { ...r('504', 'King', 'Streetcar'), figures: allDay }];
    expect(findRoute(routes, 'Lakeshore West')?.shortName).toBe('LW');
    expect(findRoute(routes, '18')?.shortName).toBe('18');
    expect(findRoute(routes, 'King')?.shortName).toBe('504');
    // The answer names the other route of that name, unless the query was the picked route's own number.
    const { otherExactMatches } = await import('../../mcp/atlasData');
    expect(otherExactMatches(routes, 'Lakeshore West', findRoute(routes, 'Lakeshore West')!).map(o => o.shortName)).toEqual(['18']);
    expect(otherExactMatches(routes, 'King', findRoute(routes, 'King')!).map(o => o.shortName)).toEqual(['304']);
    expect(otherExactMatches(routes, 'LW', findRoute(routes, 'LW')!)).toEqual([]);
  });

  // #1777: TransLink's Expo Line has no short name; asked for by its route id, the lookup found nothing.
  it('finds a route by its id, bare or as its key, after every name', async () => {
    const { findRoute } = await import('../../mcp/atlasData');
    const r = (key: string, shortName: string, longName: string | null, routeIds: string[]) => ({ key, shortName, name: shortName || longName || key, longName, mode: 'Bus', routeIds });
    const routes = [r('id:30053', '', 'Expo Line', ['30053']), r('99', '99', 'UBC B-Line', ['6641']), r('6641x', '6641', 'Other', ['777'])];
    expect(findRoute(routes, '30053')?.longName).toBe('Expo Line');
    expect(findRoute(routes, 'id:30053')?.longName).toBe('Expo Line');
    // A route's own number wins over another route's id.
    expect(findRoute(routes, '6641')?.longName).toBe('Other');
  });

  it('takes a name holding the words typed over one that only contains the letters (Metro Transit "E Line")', async () => {
    const { findRoute } = await import('../../mcp/atlasData');
    const r = (shortName: string, longName: string | null, mode = 'Bus') => ({ shortName, name: shortName, longName, mode });
    const routes = [r('901', 'METRO Blue Line', 'Light rail'), r('925', 'METRO E Line'), r('921', 'METRO A Line')];
    expect(findRoute(routes, 'E Line')?.shortName).toBe('925');
    expect(findRoute(routes, 'METRO E Line')?.shortName).toBe('925');
    expect(findRoute(routes, 'blue line')?.shortName).toBe('901');
    expect(findRoute(routes, 'a line')?.shortName).toBe('921');
  });
});


describe('schedule_changes on an old comparison (#1624)', () => {
  it('adds a note when the later schedule is more than 45 days before today', async () => {
    const { staleComparisonNote } = await import('../../mcp/tools');
    const nov19 = Date.parse('2026-11-19T12:00:00Z');
    expect(staleComparisonNote('20260527', nov19).staleNote).toMatch(/check route_frequency/);
    expect(staleComparisonNote('20261125', nov19)).toEqual({});
    expect(staleComparisonNote('20261010', nov19)).toEqual({});
  });
});

describe('schedule_changes gives trips beside the grades (#1633)', () => {
  it('carries each changed route\'s trips before and after', async () => {
    const { frequencyChanges } = await import('../../mcp/atlasData');
    const side = (pm: number, trips: number) => ({ headway: { amPeak: 15, midday: 15, pmPeak: pm, evening: 30, late: 31 }, trips, first: 300, last: 1580, runMinutes: [64, 68] });
    const file = { slug: 'x', before: { file: 'a', date: '20260819' }, after: { file: 'b', date: '20261209' }, day: 'Weekday', leftOut: [], unchanged: 0, lines: [],
      changes: [{ route: '6', name: 'Greenboro <> Rockcliffe', before: side(15, 154), after: side(38, 148), size: 'frequency' }] } as never;
    const pm = frequencyChanges(file).find(c => c.period === 'PM peak')!;
    expect([pm.before, pm.after, pm.tripsBefore, pm.tripsAfter]).toEqual([15, 38, 154, 148]);
  });
});

describe('schedule_changes never says "no service" for a route that still runs (#1674)', () => {
  it('marks a period with trips but no map grade as running', async () => {
    const { frequencyChanges } = await import('../../mcp/atlasData');
    const { scheduleSideText } = await import('../../mcp/tools');
    // Kingston 2, weekday: every 30 before; after November one direction has 2 trips, so the map grades no period.
    const before = { headway: { amPeak: 30, midday: 30, pmPeak: 30, evening: 60 }, trips: 67, first: 400, last: 1434, runMinutes: [40] };
    const after = { headway: {}, trips: 35, first: 416, last: 1434, runMinutes: [40] };
    const file = { slug: 'kingston', before: { file: 'a', date: '20260923' }, after: { file: 'b', date: '20261118' }, day: 'Weekday', leftOut: [], unchanged: [],
      changes: [{ route: '2', name: 'Division St - Train Station', before, after, size: 'frequency' }] } as never;
    const am = frequencyChanges(file).find(c => c.period === 'AM peak')!;
    expect([am.after, am.afterRuns]).toEqual([null, true]);
    expect(scheduleSideText(am.after, am.afterRuns)).toBe('Irregular');
    expect(scheduleSideText(am.before, am.beforeRuns)).toBe('every 30 min');
  });
  it('still says "no service" where the route has no trips in the period, or none that day', async () => {
    const { frequencyChanges } = await import('../../mcp/atlasData');
    const { scheduleSideText } = await import('../../mcp/tools');
    const day = { headway: { amPeak: 15, midday: 15, pmPeak: 15 }, trips: 60, first: 360, last: 1130, runMinutes: [30] };
    const file = { slug: 'x', before: { file: 'a', date: '20260923' }, after: { file: 'b', date: '20261118' }, day: 'Weekday', leftOut: [], unchanged: [],
      changes: [{ route: '9', name: null, before: { ...day, headway: { ...day.headway, evening: 30 }, last: 1380 }, after: day, size: 'frequency' },
        { route: '7', name: null, before: day, after: null, size: 'frequency' }] } as never;
    const ch = frequencyChanges(file);
    const ev = ch.find(c => c.route === '9' && c.period === 'Evening')!;
    expect(scheduleSideText(ev.after, ev.afterRuns)).toBe('no service');
    const gone = ch.find(c => c.route === '7' && c.period === 'AM peak')!;
    expect(scheduleSideText(gone.after, gone.afterRuns)).toBe('no service');
  });
});

describe('schedule_changes gives each side as its map grade (#2278)', () => {
  it('Hamilton 01 AM peak, 15 then 16 minutes, reads every 15 to every 20 with the waits beside it', async () => {
    const { mapGradeOf, scheduleSideText } = await import('../../mcp/tools');
    // #1612: past the slowest grade the map shows Irregular (no grade), as route_frequency does, not the wait (90).
    expect([15, 16, 5, 90].map(mapGradeOf)).toEqual([15, 20, 10, null]);
    expect([scheduleSideText(mapGradeOf(15), true), scheduleSideText(mapGradeOf(16), true)]).toEqual(['every 15 min', 'every 20 min']);
    expect(scheduleSideText(mapGradeOf(null), false)).toBe('no service');
  });
});

describe('waitAboveShown (#1787)', () => {
  it('flags a wait in a slower public grade than anything shown', () => {
    // RTD 31 weekday: AM peak waitMinutes 60 beside "every 10 min"; PM peak 81 beside "every 10–60 min".
    expect(waitAboveShown('every 10 min', 60)).toBe(true);
    expect(waitAboveShown('every 10–60 min', 81)).toBe(true);
    expect(waitAboveShown('every 10 min', 13)).toBe(true);
    // #2232: Metro-North Hudson, past the slowest grade a longer wait than any shown figure still counts.
    expect(waitAboveShown('every 23–62 min', 66)).toBe(true);
  });
  it('leaves a wait the shown words cover, or one in the same grade', () => {
    expect(waitAboveShown('every 10–60 min', 55)).toBe(false);
    expect(waitAboveShown('every 30 min, with one 60 min gap', 60)).toBe(false);
    expect(waitAboveShown('every 23–62 min', 62)).toBe(false);
    expect(waitAboveShown('every 45 min', 50)).toBe(false);
    expect(waitAboveShown('no service', 60)).toBe(false);
    expect(waitAboveShown(null, 60)).toBe(false);
  });
});

describe('minutesInShownText (CIV-4266)', () => {
  // The four checks' own regexes before CIV-4266, kept here so the one reader is proved to read the same minutes.
  const oldEvery = (s: string) => [...s.matchAll(/every (\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
  const oldRanges = (s: string) => [...s.matchAll(/every (\d+(?:\.\d+)?)(?:–(\d+(?:\.\d+)?))?/g)].flatMap(m => [Number(m[1]), ...(m[2] ? [Number(m[2])] : [])]);
  const oldGaps = (s: string) => [...oldRanges(s), ...[...s.matchAll(/(\d+(?:\.\d+)?) min gap/g)].map(m => Number(m[1]))];
  const texts = [
    'every 10 min', 'every 5–16 min', 'every 7.5 min', 'every 7.5–12.5 min', 'every 30 min, with one 60 min gap',
    'every 5–10 min, with one 45 min gap', 'every 5 min until 1:13 AM', 'every 20 min from 6:11 AM', 'Irregular', 'no service',
    'some trips (4), but no regular frequency', 'every 15 min until 9 AM, then every 30 min', '60 min gap', '',
  ];
  it('reads the same minutes as each check\'s old regex', () => {
    for (const t of texts) {
      expect(minutesInShownText(t)).toEqual(oldEvery(t));
      expect(minutesInShownText(t, { ranges: true })).toEqual(oldRanges(t));
      expect(minutesInShownText(t, { ranges: true, gaps: true })).toEqual(oldGaps(t));
    }
  });
  it('reads both ends of a range and a named gap only when asked', () => {
    expect(minutesInShownText('every 5–10 min, with one 45 min gap')).toEqual([5]);
    expect(minutesInShownText('every 5–10 min, with one 45 min gap', { ranges: true })).toEqual([5, 10]);
    expect(minutesInShownText('every 5–10 min, with one 45 min gap', { ranges: true, gaps: true })).toEqual([5, 10, 45]);
  });
  it('keeps edgeBehindWait and waitAboveShown exact on ranges and gaps', () => {
    expect(edgeBehindWait('every 5–10 min', 10, 'every 5 min until 1:13 AM')).toBe(false);
    expect(edgeBehindWait('every 5–10 min', 11, 'every 5 min until 1:13 AM')).toBe(true);
    expect(edgeBehindWait('every 30 min, with one 60 min gap', 45, 'every 30 min until 9 PM')).toBe(true);
    expect(waitAboveShown('every 30 min, with one 60 min gap', 61)).toBe(true);
    expect(waitAboveShown('every 5–60 min', 60)).toBe(false);
    // Atlas-Internal#2077 (CIV-6859): this pinned 8 as an edge wait, because only the range's faster end was read. 8 is inside
    // 5–10, so it is the range's own spacing; edgeWait means a wait longer than every figure shown, as edgeBehindWait reads it.
    expect(edgeWait('every 5–10 min until 1:13 AM', 8)).toBe(false);
    expect(edgeWait('every 5–10 min until 1:13 AM', 11)).toBe(true);
  });
});
