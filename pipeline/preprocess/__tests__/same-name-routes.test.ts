import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { separateSameNameRoutes, type SameNameRoute } from '../same-name-routes';

// #1289: separate lines a feed publishes under one short name get the names Ryan approved (2026-11-02).
type Run = { route: string; dir: string; stops: string[] };
function feed(routes: Array<[string, string, string]>, runs: Run[]) {
  const trips = runs.map((r, i) => ({ trip_id: `t${i}`, route_id: r.route, service_id: 'wk', direction_id: r.dir }));
  return {
    routes: routes.map(([route_id, route_short_name, route_long_name]) => ({ route_id, route_short_name, route_long_name, route_type: '2' })),
    stops: [...new Set(runs.flatMap(r => r.stops))].map(stop_id => ({ stop_id, stop_name: stop_id })),
    trips,
    stopTimes: runs.flatMap((r, i) => r.stops.map((stop_id, j) => ({ trip_id: `t${i}`, stop_id, stop_sequence: String(j + 1) }))),
  } as never;
}
const both = (route: string, stops: string[]): Run[] => [{ route, dir: '0', stops }, { route, dir: '1', stops: [...stops].reverse() }];
const cfg = (slug: string) => JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')).sameNameRoutes as SameNameRoute[];
const names = (out: any) => out.gtfs.routes.map((r: any) => [r.route_id, r.route_short_name, r.route_long_name]);

describe('separate lines sharing a short name (#1289)', () => {
  it('MARC: Brunswick, Penn and Camden become their own lines, named as MARC names them', () => {
    const gtfs = feed(
      [['11704', 'MARC', 'BRUNSWICK - WASHINGTON'], ['11705', 'MARC', 'PENN - WASHINGTON'], ['11706', 'MARC', 'CAMDEN - WASHINGTON']],
      // They meet only at Washington Union Station.
      [...both('11704', ['brk', 'pob', 'gai', 'ror', 'was']), ...both('11705', ['prs', 'abd', 'bal', 'nca', 'was']), ...both('11706', ['cam', 'jes', 'dor', 'lau', 'was'])],
    );
    const out = separateSameNameRoutes(gtfs, cfg('marc'));
    expect(names(out)).toEqual([['11704', 'Brunswick Line', ''], ['11705', 'Penn Line', ''], ['11706', 'Camden Line', '']]);
  });

  it('NYC S: the three shuttles split, as the S line map names them', () => {
    const gtfs = feed(
      [['GS', 'S', '42 St Shuttle'], ['FS', 'S', 'Franklin Avenue Shuttle'], ['H', 'S', 'Rockaway Park Shuttle']],
      [...both('GS', ['tsq', 'gct']), ...both('FS', ['fra', 'pkp']), ...both('H', ['bch', 'rpk'])],
    );
    expect(names(separateSameNameRoutes(gtfs, cfg('nyct-subway'))).map((r: string[]) => r[1])).toEqual(['42 St Shuttle', 'Franklin Shuttle', 'Rockaway Shuttle']);
  });

  it('MBTA Green Line Shuttle (CIV-5110, Winter 2024 feed 20231203): Kenmore–Copley and Lechmere–North Station split', () => {
    const gtfs = feed(
      [['Shuttle-CopleyKenmore', 'Green Line Shuttle', 'Kenmore - Copley'], ['Shuttle-LechmereNorthStation', 'Green Line Shuttle', 'Lechmere - North Station']],
      [...both('Shuttle-CopleyKenmore', ['ken', 'hyn', 'cpl']), ...both('Shuttle-LechmereNorthStation', ['lech', 'scp', 'nst'])],
    );
    expect(names(separateSameNameRoutes(gtfs, cfg('mbta'))).map((r: string[]) => r[1])).toEqual(['Kenmore–Copley Shuttle', 'Lechmere–North Station Shuttle']);
  });

  it('Metro St Louis 4: a one-way loop counts as running both ways', () => {
    const gtfs = feed([['19750', '4', 'Natural Bridge'], ['19795', '4', '19th & Central']],
      [...both('19750', ['a', 'b', 'c']), { route: '19795', dir: '0', stops: ['x', 'y', 'z', 'x'] }]);
    expect(names(separateSameNameRoutes(gtfs, cfg('metrostlouis'))).map((r: string[]) => r[1])).toEqual(['4 Natural Bridge', '4 19th & Central']);
  });

  it('Edmonton: ETS 610 keeps its name, Fort Saskatchewan 610 becomes "610 Westpark"', () => {
    const gtfs = feed([['610', '610', "O'Leary - Lago Lindo"], ['F610', '610', 'Westpark']], [...both('610', ['a', 'b']), ...both('F610', ['c', 'd'])]);
    expect(names(separateSameNameRoutes(gtfs, cfg('edmonton')))).toEqual([['610', '610', "O'Leary - Lago Lindo"], ['F610', '610 Westpark', '']]);
  });

  it('legitimate: STL 12 stays one route (one route per direction, the long name its destination)', () => {
    const gtfs = feed([['12E', '12', 'Pont-Viau'], ['12W', '12', 'Métro Cartier']],
      [{ route: '12E', dir: '0', stops: ['a', 'b', 'c'] }, { route: '12W', dir: '1', stops: ['c2', 'b2', 'a2'] }]);
    expect(separateSameNameRoutes(gtfs).splits).toEqual([]);
  });

  it('legitimate: a variant pair stays one route (MTD 3 Lavender and Lavender Alternate: shared stops; 17 Cherry Alternate: contained name)', () => {
    const shared = feed([['L', '3', 'Lavender'], ['LA', '3', 'Lavender Alternate']], [...both('L', ['a', 'b', 'c', 'd']), ...both('LA', ['a', 'b', 'c', 'e'])]);
    expect(separateSameNameRoutes(shared).splits).toEqual([]);
    const contained = feed([['C', '17', 'Cherry'], ['CA', '17', 'Cherry Alternate']], [...both('C', ['a', 'b']), ...both('CA', ['c', 'd'])]);
    expect(separateSameNameRoutes(contained).splits).toEqual([]);
  });

  it('regression: STL 244 in a feed holding two timetables stays one route (the versions never run on the same date)', () => {
    // The archived zip held STL's August timetable (244 to Montréal, until Oct 30) and its October one (244 to the
    // REM, from Oct 31); once the E/O route_ids are joined, each version runs both directions.
    const gtfs = feed([['AOUT26244E', '244', 'Montréal – Sainte-Dorothée'], ['OCTO26244E', '244', 'Station du REM Bois-Franc Ouest – Sainte-Dorothée']],
      [...both('AOUT26244E', ['mtl', 'a', 'b', 'sd']), ...both('OCTO26244E', ['rem', 'c', 'd', 'sd2'])]);
    const g = gtfs as any;
    g.trips.forEach((t: any) => { t.service_id = t.route_id.startsWith('AOUT') ? 'AOUT26SEM' : 'OCTO26SEM'; });
    g.calendar = [
      { service_id: 'AOUT26SEM', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20260822', end_date: '20261030' },
      { service_id: 'OCTO26SEM', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20261031', end_date: '20270108' },
    ];
    g.calendarDates = [];
    expect(separateSameNameRoutes(gtfs).splits).toEqual([]);
    // One shared date (a calendar_dates addition) makes them run side by side: the build asks for names again.
    g.calendarDates = [{ service_id: 'AOUT26SEM', date: '20261102', exception_type: '1' }];
    expect(() => separateSameNameRoutes(gtfs)).toThrow(/"244" routes are separate lines/);
  });

  it('legitimate: named lines on different dates keep their names (MBTA shuttles run on separate diversion dates)', () => {
    const gtfs = feed([['Shuttle-BostonCollegeKenmore', 'Shuttle', 'Boston College - Kenmore (Shuttle)'], ['Shuttle-ClevelandCircleKenmore', 'Shuttle', 'Cleveland Circle - Kenmore (Shuttle)']],
      [...both('Shuttle-BostonCollegeKenmore', ['bc', 'a', 'ken']), ...both('Shuttle-ClevelandCircleKenmore', ['cc', 'b', 'ken2'])]);
    const g = gtfs as any;
    g.trips.forEach((t: any) => { t.service_id = t.route_id.includes('Boston') ? 'd1' : 'd2'; });
    g.calendar = [];
    g.calendarDates = [{ service_id: 'd1', date: '20261205', exception_type: '1' }, { service_id: 'd2', date: '20261212', exception_type: '1' }];
    expect(names(separateSameNameRoutes(gtfs, cfg('mbta'))).map((r: string[]) => r[1])).toEqual(['Boston College–Kenmore Shuttle', 'Cleveland Circle–Kenmore Shuttle']);
  });

  it('legitimate: dated lines that run on the same dates still split (MARC with a calendar)', () => {
    const gtfs = feed(
      [['11704', 'MARC', 'BRUNSWICK - WASHINGTON'], ['11705', 'MARC', 'PENN - WASHINGTON'], ['11706', 'MARC', 'CAMDEN - WASHINGTON']],
      [...both('11704', ['brk', 'pob', 'gai', 'ror', 'was']), ...both('11705', ['prs', 'abd', 'bal', 'nca', 'was']), ...both('11706', ['cam', 'jes', 'dor', 'lau', 'was'])],
    );
    const g = gtfs as any;
    g.calendar = [{ service_id: 'wk', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20261201', end_date: '20270131' }];
    g.calendarDates = [{ service_id: 'wk', date: '20261225', exception_type: '2' }];
    expect(names(separateSameNameRoutes(gtfs, cfg('marc'))).map((r: string[]) => r[1])).toEqual(['Brunswick Line', 'Penn Line', 'Camden Line']);
  });

  it('separate lines with no configured names fail the build, naming what to add', () => {
    const gtfs = feed([['1', 'X', 'North Line'], ['2', 'X', 'South Line']], [...both('1', ['a', 'b']), ...both('2', ['c', 'd'])]);
    expect(() => separateSameNameRoutes(gtfs)).toThrow(/"X" routes are separate lines but have no distinct names; add sameNameRoutes entries .*"North Line" \(1\), "South Line" \(2\)/);
  });
});
