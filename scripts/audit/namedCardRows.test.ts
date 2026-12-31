import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UNEVEN_LINE_CARDS } from '../../shared/lastStopLines';
import { ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import fixtures from '../../shared/__tests__/fixtures/other-routes-buses-7226.json';
import { CODE_EXCEPTIONS } from './codeExceptions';
import { AGENCY_CONFIG_LISTS, agencyConfigList, agencyConfigs, checkNamedCards, NAMED_LISTS, namesMatchingNothing, routeOffThatDay } from './namedCardRows';

/** The top-level lists in these files that hold an agency::name in quotes, comments and functions left out. */
const listsIn = (sources: readonly string[]): string[] => sources.flatMap(source => source.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*/g, '').split(/^(?=(?:export )?(?:const|function|async function|class|type|interface) )/m)
  .filter(part => /^(?:export )?const /.test(part) && !/^[^\n]*=> /.test(part.split('\n')[0].replace(/\.(?:map|flatMap)\(.*/, '')) && /['"`][a-z0-9-]+::[^'"`\n]/.test(part)).map(part => /const (\w+)/.exec(part)![1]));
const names = [...ROWS_KEPT_AS_MAIN, ...UNEVEN_LINE_CARDS];
const f = (properties: Record<string, unknown>) => ({ properties });
const row = { routeId: '181', directionId: 1, headsign: 'SHORT HILLS HILTON HOTEL VIA VAUXHALL', day: 'Sunday' };
const line = { routeId: '239', directionId: 0, headsign: 'HOBOKEN', day: 'Weekday' };

describe('a card named by hand that matches nothing is listed (CIV-6775)', () => {
  it('is quiet while the row and the line are in the file', () => {
    expect(namesMatchingNothing({ kind: 'line', names }, 'njt', [f(row), f(line)])).toEqual([]);
  });
  it.each([
    ['a new destination', { ...row, headsign: 'SHORT HILLS' }], ['a new route ID', { ...row, routeId: '182' }], ['another direction', { ...row, directionId: 0 }],
    ['another day', { ...row, day: 'Saturday' }], ['only a stop', { ...row, stopId: '9' }],
  ])('names the row after %s', (_, changed) => {
    expect(namesMatchingNothing({ kind: 'line', names }, 'njt', [f(changed), f(line)])).toEqual(['njt::181::1|SHORT HILLS HILTON HOTEL VIA VAUXHALL|Sunday|midday']);
  });
  it('the lines left off by name are on the exceptions list, for the same agencies', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/lastStopLines.ts' && e.link === 'CIV-6775').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...UNEVEN_LINE_CARDS].map(k => k.split('::')[0]))].sort());
  });
});

describe('the other lists of names (CIV-7589)', () => {
  const samtrans = { routeId: '138', routeShortName: '138', directionId: 0, headsign: 'Hillsdale', day: 'Weekday', headwayByPeriod: { midday: 30 } };
  const card = (name: string) => ({ kind: 'card' as const, names: [name] });

  it('a card is found by its short name, and missed once that changes', () => {
    const list = card('samtrans::138::0|Weekday|pmPeak');
    expect(namesMatchingNothing(list, 'samtrans', [f(samtrans)])).toEqual([]);
    for (const change of [{ routeShortName: '138X' }, { directionId: 1 }, { day: 'Saturday' }]) expect(namesMatchingNothing(list, 'samtrans', [f({ ...samtrans, ...change })])).toEqual(['samtrans::138::0|Weekday|pmPeak']);
  });
  it('a card of an agency with no short names is found by its route id, whatever its timetable number (LA Metro 910)', () => {
    const j = { ...samtrans, routeShortName: '', routeId: '910-13207', directionId: 1 }, list = card('lacmta::910::1|Weekday|pmPeak');
    expect(namesMatchingNothing(list, 'lacmta', [f(j)])).toEqual([]);
    expect(namesMatchingNothing(list, 'lacmta', [f({ ...j, routeId: '910-13999' })])).toEqual([]);
    expect(namesMatchingNothing(list, 'lacmta', [f({ ...j, routeId: '950-13207' })])).toHaveLength(1);
  });
  it('a card named with its route ids is missed once one of them leaves it or takes a new id', () => {
    const list = card('mtd-champaign::3 LAVENDER+LAVENDER ALT::0|Weekday|midday');
    const real = fixtures['champaign-3'] as unknown as Array<{ properties: Record<string, unknown> }>;
    expect(namesMatchingNothing(list, 'mtd-champaign', real)).toEqual([]);
    expect(namesMatchingNothing(list, 'mtd-champaign', real.filter(r => r.properties.routeId === 'LAVENDER'))).toHaveLength(1);
    expect(namesMatchingNothing(list, 'mtd-champaign', real.map(r => (r.properties.routeId === 'LAVENDER ALT' ? f({ ...r.properties, routeId: 'LAVENDER LATE' }) : r)))).toHaveLength(1);
  });
  it('a route is found by its id, and a card by its day', () => {
    expect(namesMatchingNothing({ kind: 'route', names: ['indigo::6'] }, 'indigo', [f({ routeId: '6' })])).toEqual([]);
    expect(namesMatchingNothing({ kind: 'route', names: ['indigo::6'] }, 'indigo', [f({ routeId: '60', routeShortName: '6' })])).toEqual(['indigo::6']);
    expect(namesMatchingNothing({ kind: 'short', names: ['carta::XP1'] }, 'carta', [f({ routeId: '1256', routeShortName: 'XP1' })])).toEqual([]);
    expect(namesMatchingNothing({ kind: 'short', names: ['carta::XP1'] }, 'carta', [f({ routeId: 'XP1', routeShortName: 'XP10' })])).toEqual(['carta::XP1']);
    const list = { kind: 'day' as const, names: ['smat::30::Weekday::amPeak'] };
    expect(namesMatchingNothing(list, 'smat', [f({ routeId: 'x', routeShortName: '30', day: 'Weekday' })])).toEqual([]);
    expect(namesMatchingNothing(list, 'smat', [f({ routeId: 'x', routeShortName: '30', day: 'Sunday' })])).toEqual(['smat::30::Weekday::amPeak']);
  });
  it('a route list line is found by its route id and day', () => {
    const list = { kind: 'list' as const, names: ['colts::41|Weekday|amPeak'] };
    expect(namesMatchingNothing(list, 'colts', [f({ routeId: '41', day: 'Weekday' })])).toEqual([]);
    for (const change of [{ routeId: '42' }, { day: 'Sunday' }]) expect(namesMatchingNothing(list, 'colts', [f({ routeId: '41', routeShortName: '41', day: 'Weekday', ...change })])).toEqual(['colts::41|Weekday|amPeak']);
  });
  it('the stop line kept at its first platform is missed once its route, direction or day changes (CIV-7668)', () => {
    const list = NAMED_LISTS.find(l => l.list === 'KEEPS_FIRST_PLATFORM')!, gs = { routeId: 'GS', routeShortName: 'GS', directionId: 1, headsign: 'Federal Center', day: 'Weekday' };
    expect(namesMatchingNothing(list, 'rtd-denver', [f(gs)])).toEqual([]);
    for (const change of [{ routeId: 'GS2' }, { directionId: 0 }, { day: 'Saturday' }]) expect(namesMatchingNothing(list, 'rtd-denver', [f({ ...gs, ...change })])).toEqual(['rtd-denver::GS::1|Weekday|amPeak']);
  });
  it('a stop card line named by its route and stop is missed once the stop goes or the route no longer serves it (CIV-7449)', () => {
    const missed = (features: Parameters<typeof namesMatchingNothing>[2]) => namesMatchingNothing({ kind: 'stop', names: ['niagara::209|3071'] }, 'niagara', features);
    expect(missed([f({ stopId: '3071', routeIds: ['105', '209'] })])).toEqual([]);
    expect(missed([f({ stopId: '3071', routeIds: ['105'] })])).toEqual(['niagara::209|3071']);
    expect(missed([f({ routeId: '209', routeShortName: '209', directionId: 0, day: 'Saturday' })])).toEqual(['niagara::209|3071']);
  });
  it('a stop card line is missed once its route\'s id or day changes, or it no longer calls at the stop (CIV-7449)', () => {
    const name = 'metrohouston::237|11605|Weekday|overnight', list = NAMED_LISTS.find(l => l.list === 'KEPT_STOP_LINES')!;
    const route = { routeId: '237', routeShortName: '237', directionId: 1, headsign: 'DOWNTOWN', day: 'Weekday' }, stop = { stopId: '11605', stopName: 'Baytown Park & Ride', routeIds: ['237'] };
    expect(namesMatchingNothing(list, 'metrohouston', [f(route), f(stop)])).toEqual([]);
    for (const change of [{ routeId: '238' }, { day: 'Saturday' }]) expect(namesMatchingNothing(list, 'metrohouston', [f({ ...route, ...change }), f(stop)])).toEqual([name]);
    for (const change of [{ stopId: '11606' }, { routeIds: ['236'] }]) expect(namesMatchingNothing(list, 'metrohouston', [f(route), f({ ...stop, ...change })])).toEqual([name]);
    expect(routeOffThatDay('stop', name, 'metrohouston', [f({ ...route, day: 'Saturday' })])).toBe(true);
  });
  it('a row named by its direction is found where the card draws it from a sister route (NJ Transit 163S)', () => {
    const own = { routeId: '56', routeShortName: '163S', directionId: 1, headsign: 'UPPER RIDGEWOOD', day: 'Weekday' }, sister = { routeId: '55', routeShortName: '163', directionId: 0, headsign: 'NEW YORK', day: 'Weekday' };
    const list = { kind: 'way' as const, names: ['njt::163S::Weekday::late::0'] };
    expect(namesMatchingNothing(list, 'njt', [f(own), f(sister)])).toEqual([]);
    expect(namesMatchingNothing(list, 'njt', [f(own)])).toEqual(['njt::163S::Weekday::late::0']);
  });
  it('a row named by its direction, and by its sign, is missed once either changes (CIV-7057)', () => {
    const own = { routeId: '103', routeShortName: '103', directionId: 1, headsign: 'Decatur & Blue Diamond', day: 'Weekday' };
    const plain = 'rtcsnv::103::Weekday::overnight::1', signed = `${plain}::decatur & blue diamond`, noName = 'cape-cod::::Saturday::evening::0';
    expect(namesMatchingNothing({ kind: 'way', names: [plain, signed] }, 'rtcsnv', [f(own)])).toEqual([]);
    expect(namesMatchingNothing({ kind: 'way', names: [plain, signed] }, 'rtcsnv', [f({ ...own, headsign: 'Elsewhere' })])).toEqual([signed]);
    expect(namesMatchingNothing({ kind: 'way', names: [plain, signed] }, 'rtcsnv', [f({ ...own, directionId: 0 })])).toEqual([plain, signed]);
    expect(namesMatchingNothing({ kind: 'way', names: [noName] }, 'cape-cod', [f({ routeId: 'x', routeShortName: null, directionId: 0, day: 'Saturday' })])).toEqual([]);
    expect(routeOffThatDay('way', noName, 'cape-cod', [f({ routeId: 'x', routeShortName: null, directionId: 0, day: 'Weekday' })])).toBe(true);
  });
  it('a route with no service that day is told apart from a name gone stale', () => {
    const t3 = 't3-transit::76424|Saturday|midday', weekday = { routeId: '76424', routeShortName: '23', day: 'Weekday' };
    expect(routeOffThatDay('list', t3, 't3-transit', [f(weekday)])).toBe(true);
    expect(routeOffThatDay('list', t3, 't3-transit', [f({ ...weekday, routeId: '80000' })])).toBe(false);
    expect(routeOffThatDay('list', t3, 't3-transit', [f(weekday), f({ ...weekday, day: 'Saturday' })])).toBe(false);
    expect(routeOffThatDay('line', 'njt::181::1|SHORT HILLS|Sunday|midday', 'njt', [f({ ...row, headsign: 'ELSEWHERE' })])).toBe(false);
    expect(routeOffThatDay('day', 'smat::30::Weekday::amPeak', 'smat', [f({ routeId: 'x', routeShortName: '30', day: 'Sunday' })])).toBe(true);
    expect(routeOffThatDay('card', 'samtrans::138::0|Saturday|pmPeak', 'samtrans', [f(samtrans)])).toBe(true);
    expect(routeOffThatDay('route', 'indigo::6', 'indigo', [])).toBe(false);
  });
  it('a row named by its direction is found where the card draws it from a sister route (NJ Transit 163S)', () => {
    const own = { routeId: '56', routeShortName: '163S', directionId: 1, headsign: 'UPPER RIDGEWOOD', day: 'Weekday' }, sister = { routeId: '55', routeShortName: '163', directionId: 0, headsign: 'NEW YORK', day: 'Weekday' };
    const list = { kind: 'way' as const, names: ['njt::163S::Weekday::late::0'] };
    expect(namesMatchingNothing(list, 'njt', [f(own), f(sister)])).toEqual([]);
    expect(namesMatchingNothing(list, 'njt', [f(own)])).toEqual(['njt::163S::Weekday::late::0']);
  });
  it('a stop card line named in an agency\'s settings is missed once its route, day or stop goes (CIV-7590)', async () => {
    const list = agencyConfigList('bareEndTimes', [['via', { bareEndTimes: [{ route: '25', day: 'Weekday', period: 'evening', stopIds: ['93939', '1'], date: '2026-12-28' }] }], ['other', {}]]);
    const name = 'via::25|93939|Weekday|evening', second = 'via::25|1|Weekday|evening';
    expect([...list.names]).toEqual([name, second]);
    expect(list.dates!.get(name)).toBe('2026-12-28');
    const route = { routeId: '25-1', routeShortName: '25', directionId: 0, day: 'Weekday' }, stops = [f({ stopId: '93939', routeIds: ['25-1'] }), f({ stopId: '1', routeIds: ['25-1'] })];
    expect(namesMatchingNothing(list, 'via', [f(route), ...stops])).toEqual([]);
    expect(namesMatchingNothing(list, 'via', [f({ ...route, routeShortName: null, routeId: '25' }), f({ stopId: '93939', routeIds: ['25'] })])).toEqual([second]);
    for (const change of [{ routeShortName: '26' }, { day: 'Saturday' }, { routeId: '25-2' }]) expect(namesMatchingNothing(list, 'via', [f({ ...route, ...change }), ...stops])).toEqual([name, second]);
    const saturdays = JSON.stringify({ features: [f({ ...route, day: 'Saturday' }), ...stops] }), gone = JSON.stringify({ features: [f(route), stops[1]] });
    expect((await checkNamedCards(async () => saturdays, [list])).offThatDay.map(n => n.name)).toEqual([second, name]);
    expect((await checkNamedCards(async () => gone, [list])).stale).toEqual([{ name, list: 'bareEndTimes' }]);
  });
  it('every list in an agency\'s settings that names a route, a day and a part of the day is checked, or says why not', () => {
    const leftOut = new Map([
      ['branchReadCorrections', 'a correction to how a branch is read, by direction and no stop; the data run applies it'],
      ['historyHiddenFigures', 'about past timetables, which the live file doesn\'t hold'],
    ]);
    const names = (row: unknown) => row !== null && typeof row === 'object' && 'day' in row && 'period' in row && Object.keys(row).some(k => /^route/.test(k));
    const found = new Set(agencyConfigs().flatMap(([, config]) => Object.entries(config).filter(([, rows]) => Array.isArray(rows) && rows.some(names)).map(([key]) => key)));
    expect(found.size).toBeGreaterThan(1);
    expect([...found].filter(key => !leftOut.has(key) && !(AGENCY_CONFIG_LISTS as readonly string[]).includes(key))).toEqual([]);
  });
  it('every list in shared/ that names an agency\'s route, card or stop is checked, or says why not', () => {
    const leftOut = new Map([
      ['SLOWER_PLATFORM_READ', 'about how a line is measured, not a card; CIV-8066'], ['EXCLUDED_VARIANT_FAMILIES', 'about which routes share a card, not a card\'s words; CIV-8066'],
      ['EXCLUDED_VARIANT_MEMBERS', 'about which routes share a card, not a card\'s words; CIV-8066'], ['LIVE_DASHBOARD_NOTES', 'the Live pages; CIV-8066'],
      ['LIVE_DASHBOARD_UNCERTAIN_START', 'the Live pages; CIV-8066'], ['LIVE_DIVERSIONS', 'the Live pages; CIV-8066'], ['LIVE_ANALYSIS_ROUTES', 'the Live pages; CIV-8066'],
    ]);
    // A name can stand alone ('carta::XP1'), be one field of a row ({ route: 'ttc::87', stops: [...] }) or be put together (`dart::${stop}|Sunday|...`).
    const found = listsIn((readdirSync('shared', { recursive: true }) as string[]).filter(n => n.endsWith('.ts') && !/__tests__|\.test\.ts$/.test(n)).map(n => readFileSync(`shared/${n}`, 'utf8')));
    expect(found.filter(name => !leftOut.has(name) && !NAMED_LISTS.some(l => l.list === name))).toEqual([]);
    expect([...leftOut.keys()].filter(name => !found.includes(name))).toEqual([]);
    // And the other way: each list the check reads is found here, so taking one out of it fails above.
    expect(NAMED_LISTS.filter(l => l.names.size > 0 && l.file.startsWith('shared/') && !found.includes(l.list)).map(l => l.list)).toEqual([]);
  });
  it.each([
    ['route names only', "export const NEW = new Set(['ttc::501']);"], ['a route and a stop', "const NEW = new Set(['niagara::209|3071']);"],
    ['separate fields', "const NEW: readonly Row[] = [\n  { route: 'ttc::87', stops: ['1'], when: ['Sunday|overnight'] },\n];"], ['a name put together', "const NEW = new Set(['1'].map(stop => `dart::${stop}|Sunday|overnight|1|A`));"],
    ['a map', "export const NEW: Row = {\n  'njt::1::1|Weekday|pmPeak': [25],\n};"],
  ])('a new list of %s is noticed', (_, source) => { expect(listsIn([source])).toEqual(['NEW']); });
  it('a name in a comment, or in a function, is no list', () => {
    expect(listsIn(["// like 'ttc::501'\nconst A = 1;\n/** 'ttc::87' */\nexport function b() { return 'ttc::5'; }"])).toEqual([]);
  });
  it('a row read by its own short name is missed where only a sister route draws that direction', () => {
    const own = { routeId: '56', routeShortName: '163S', directionId: 1, headsign: 'UPPER RIDGEWOOD', day: 'Weekday' }, sister = { routeId: '55', routeShortName: '163', directionId: 0, headsign: 'NEW YORK', day: 'Weekday' };
    const names = ['njt::163S::Weekday::late::0'];
    expect(namesMatchingNothing({ kind: 'row', names }, 'njt', [f(own), f(sister)])).toEqual(names);
    expect(namesMatchingNothing({ kind: 'row', names }, 'njt', [f({ ...own, directionId: 0 })])).toEqual([]);
    const signed = ['njt::163S::Weekday::late::0::upper ridgewood'];
    expect(namesMatchingNothing({ kind: 'row', names: signed }, 'njt', [f({ ...own, directionId: 0 })])).toEqual([]);
    expect(namesMatchingNothing({ kind: 'row', names: signed }, 'njt', [f({ ...own, directionId: 0, headsign: 'NEW YORK' })])).toEqual(signed);
    expect(['WRONG_COUNT_ROWS', 'LATE_START_ROWS', 'NO_BUS_ROWS'].map(l => NAMED_LISTS.find(n => n.list === l)!.kind)).toEqual(['row', 'row', 'way']);
  });
  it('a line kept off a platform is found while the platform is there and its station has the route, in the file\'s week or not (CIV-7668)', () => {
    const name = 'octranspo::406|RR990|Weekday|pmPeak', list = { kind: 'platform' as const, names: [name] };
    const at = { stopId: 'RR990', parentStation: 'RR', routeIds: ['99'] }, beside = { stopId: 'RR991', parentStation: 'RR', routeIds: ['406'] };
    expect(namesMatchingNothing(list, 'octranspo', [f(at), f(beside)])).toEqual([]);
    expect(namesMatchingNothing(list, 'octranspo', [f({ ...at, routeIds: ['406'] })])).toEqual([]);
    for (const changed of [[f({ ...at, stopId: 'RR992' }), f(beside)], [f(at), f({ ...beside, routeIds: ['407'] })], [f(at), f({ ...beside, parentStation: 'SS' })]]) {
      expect(namesMatchingNothing(list, 'octranspo', changed)).toEqual([name]);
      expect(routeOffThatDay('platform', name, 'octranspo', [...changed, f({ routeId: '406', day: 'Sunday' })])).toBe(false);
    }
  });
  it('a stop card row named by its stop, route and sign is missed once any of them changes (CIV-7567)', () => {
    const signed = 'dart::22729|Sunday|overnight|27513|RED LINE - PARKER ROAD', plain = 'dart::22729|Sunday|overnight|27513|(route)', list = { kind: 'stopRow' as const, names: [signed, plain] };
    const row = { routeId: '27513', routeShortName: 'RED', directionId: 0, headsign: 'RED LINE - PARKER ROAD', day: 'Sunday' }, stop = { stopId: '22729', routeIds: ['27513'] };
    expect(namesMatchingNothing(list, 'dart', [f(row), f(stop)])).toEqual([]);
    expect(namesMatchingNothing(list, 'dart', [f({ ...row, headsign: 'PARKER ROAD' }), f(stop)])).toEqual([signed]);
    for (const [r, s] of [[{ ...row, routeId: '1' }, stop], [{ ...row, day: 'Saturday' }, stop], [row, { ...stop, stopId: '2' }], [row, { ...stop, routeIds: ['1'] }]]) expect(namesMatchingNothing(list, 'dart', [f(r), f(s)])).toEqual([signed, plain]);
    expect(routeOffThatDay('stopRow', signed, 'dart', [f({ ...row, day: 'Saturday' }), f(stop)])).toBe(true);
    expect(routeOffThatDay('stopRow', signed, 'dart', [f({ ...row, routeId: '1' }), f(stop)])).toBe(false);
  });
  it('a stop card line named by its route, direction, sign and stop is missed once any of them changes (CIV-7605)', () => {
    const name = 'lacmta::108::0|Saturday|pmPeak|Passons / Slauson|1637', list = { kind: 'signStop' as const, names: [name] };
    const row = { routeId: '108-13207', routeShortName: '', directionId: 0, headsign: 'Passons / Slauson', day: 'Saturday' }, stop = { stopId: '1637', routeIds: ['108-13207'] };
    expect(namesMatchingNothing(list, 'lacmta', [f(row), f(stop)])).toEqual([]);
    for (const [r, s] of [[{ ...row, routeId: '110-13207' }, { ...stop, routeIds: ['110-13207'] }], [{ ...row, directionId: 1 }, stop], [{ ...row, day: 'Weekday' }, stop], [{ ...row, headsign: 'Slauson' }, stop], [row, { ...stop, stopId: '2' }], [row, { ...stop, routeIds: ['1'] }]]) expect(namesMatchingNothing(list, 'lacmta', [f(r), f(s)])).toEqual([name]);
    expect(routeOffThatDay('signStop', name, 'lacmta', [f({ ...row, day: 'Weekday' }), f(stop)])).toBe(true);
    expect(routeOffThatDay('signStop', name, 'lacmta', [f({ ...row, routeId: '110-13207' }), f(stop)])).toBe(false);
  });
  it('KEPT_PACE_LINES is read one stop at a time', () => {
    const names = NAMED_LISTS.find(l => l.list === 'KEPT_PACE_LINES')!.names;
    expect([names.has('cta::146::1|Weekday|pmPeak|Marine Drive & Wilson|2355'), names.has('cta::146::1|Weekday|pmPeak|Marine Drive & Wilson|2357')]).toEqual([true, true]);
    for (const name of names) expect(name.split('::')[2].split('|')).toHaveLength(5);
  });
  it('a stop card line that keeps main\'s wait is missed once its route, direction, day, sign or stop changes (CIV-7593)', () => {
    const name = 'nctd::303::0|Weekday|late|Vista|octc', list = { kind: 'signStop' as const, names: [name] };
    const row = { routeId: '303', routeShortName: '303', directionId: 0, headsign: 'Vista', day: 'Weekday' }, stop = { stopId: 'octc', routeIds: ['303'] };
    expect(NAMED_LISTS.find(l => l.list === 'FEW_BUSES_KEPT_AS_MAIN')!.names.has(name)).toBe(true);
    expect(namesMatchingNothing(list, 'nctd', [f(row), f(stop)])).toEqual([]);
    for (const [r, s] of [[{ ...row, routeShortName: '302' }, stop], [{ ...row, directionId: 1 }, stop], [{ ...row, day: 'Sunday' }, stop], [{ ...row, headsign: 'Town Center' }, stop], [row, { ...stop, stopId: '2' }]]) expect(namesMatchingNothing(list, 'nctd', [f(r), f(s)])).toEqual([name]);
    expect(routeOffThatDay('signStop', name, 'nctd', [f({ ...row, day: 'Sunday' }), f(stop)])).toBe(true);
  });
});
