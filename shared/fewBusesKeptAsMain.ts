/**
 * CIV-7593 (Strategy, 2026-12-31): stop card lines, by name, that keep main's wait though only 1 or 2 of their buses leave there: with trips and hours the card
 * would leave out a bus with no line of its own, and main's words cover that bus or come within one wait of it. North County 303 to Vista at octc,
 * weekday late, stays "every 31 min until 12:07 AM": its one bus leaves at 11:16 PM, and the 11:48 goes to Town Center, which has no line there.
 * A line is also named where the trips would give an hour its bus doesn't leave in.
 * agency::short name::direction|day|part of the day|destination|stop. They go when CIV-7277 step 3.1 gives every bus a line.
 */
const named = (lines: readonly string[], stops: readonly string[]): string[] => lines.flatMap(line => stops.map(stop => `${line}|${stop}`));

export const FEW_BUSES_KEPT_AS_MAIN: ReadonlySet<string> = new Set([
  ...named(['beeline::20::1|Saturday|amPeak|The Bronx Bedford Park'], ['4003']),
  ...named(['brampton::511::0|Weekday|evening|ZUM STEELES EAST'], ['15033003']),
  ...named(['brampton::511::0|Saturday|evening|ZUM STEELES EAST-GTT'], ['00000470', '00000530', '00000540', '00093000', '15033005', '15033006']),
  ...named(['brampton::18::1|Sunday|late|DIXIE SOUTH'], ['00000220', '00023070', '00023150', '00045528']),
  // Wrong hour: the bus leaves between 9:41 and 9:46 PM, and the trips would say "10–11 PM" (Strategy, 2027-01-01).
  ...named(['broward-transit::07::1|Saturday|evening|Nw 210 Ave'], ['3516', '4750_Merged_2', '4995', '4997', '4998', '5508']),
  ...named(['cincinnatimetro::24::1|Saturday|late|Northside Transit Ctr', 'cincinnatimetro::24::1|Sunday|late|Northside Transit Ctr'], ['BEEMEAo', 'MADOBSi']),
  ...named(['cta::126::0|Weekday|late|Jackson & Austin Terminal', 'cta::126::0|Saturday|late|Jackson & Austin Terminal', 'cta::126::0|Sunday|late|Jackson & Austin Terminal'], ['29']),
  ...named(['cta::52::1|Saturday|late|Kedzie & Chicago'], ['227']),
  ...named(['thebus::2::1|Weekday|evening|WAIKIKI - KAHALA MALL Via DIAMOND HEAD'], ['227']),
  ...named(['dart::425::0|Saturday|late|LINE STREETCAR - CITYPLACE'], ['21966']),
  ...named(['eugene-ltd::EmX::0|Sunday|amPeak|Gateway Sta. via RiverBend Station'], ['02504']),
  ...named(['grt::61::1|Weekday|late|Conestoga College'], ['1580']),
  ...named(['hamilton::05::1|Sunday|late|MOUNT ALBION LOOP via GREENHILL'], ['1361', '1592', '1593', '1594', '1595', '1597', '1605', '1607', '2430', '2432', '355972', '356037', '356040']),
  ...named(['metro-transit::68::1|Sunday|amPeak|Robert St / 5th & South / Via Southview'], ['41294', '9980', '9994']),
  ...named(['mtd-champaign::50::1|Saturday|late|Round Barn Road'], [
    '1STDAN:1', '1STDAN:5', 'CHCHNEIL:3', 'CHCHPRRE:1', 'CHCHSTE:1', 'CHCHSTE:6', 'GRN1ST:2', 'GRN2ND:1', 'GRN4TH:1', 'GRNLCST:1', 'GRNRNDLF:3',
    'GRNSTE:4', 'IT', 'JOHNPRRE:1', 'MNCHSNT:3', 'RNDLFHIL:2', 'RNDLFHLY:2', 'RNDLFWHT:2'
  ]),
  ...named(['mtd-champaign::8::0|Weekday|amPeak|Lincoln Square'], [
    'FLBRDWY:1', 'FLBUSEY:1', 'FLOD:2', 'FLVIN:2', 'FLVIN:3', 'GHFRACE:3', 'ODMIDN:2', 'ODMIDN:4', 'ODMIDS:2', 'ODMIDS:4', 'ODNS:1', 'ODSS:4',
    'RACEHLMS:2', 'RACEHLMS:4', 'RACEMHRY:4', 'RACEUA:1', 'RACEWDSR:7', 'VINBKWD:2', 'VINCO:2', 'VINGHF:2', 'VINHLMS:2', 'VINHLMS:4', 'VINMFRD:2',
    'VINMHRY:2', 'VINSCVL:2', 'WDSRCLV:1', 'WDSRVIN:1', 'WDSRVIN:5'
  ]),
  ...named(['nctd::303::0|Weekday|late|Vista'], [
    '20039', '20045', '20155', '20161', '20164', '20166', '20171', '20176', '20180', '20185', '20197', '20431', '20538', '20567', '20582', '20587',
    '22153', '22558', '22638', '22773', '22774', '22777', '25042', 'octc'
  ]),
  ...named(['nfta::14::1|Weekday|pmPeak|The Shops - Ridge Road'], ['12890', '14830', '24880', '56820', '58908']),
  ...named(['njt::13::1|Sunday|late|NUTLEY CLIFTON VIA BROAD ST STA'], ['2091', '2134', '2135', '2136', '2137', '2139', '2142', '2212', '2214', '2428', '2445', '40906']),
  ...named(['njt::29::1|Sunday|late|BLOOMFIELD AVE WEST CALDWELL'], ['2240', '2249', '2275']),
  // Wrong hour: the bus leaves at 7:35 AM, and the trip would say "8–9 AM" (Strategy, 2027-01-01).
  ...named(['njt::167::1|Weekday|amPeak|NEW MILFORD'], ['38734']),
  ...named(['pace-bus::568::0|Sunday|evening|Sheridan Rd & Washington St'], ['568e0095']),
  ...named(['pasadenatransit::10::1|Weekday|evening|Old Pasadena & Old Pasadena'], ['40']),
  ...named(['pvpta::Silver::0|Weekday|pmPeak|PV Library'], ['26183']),
  ...named(['pvta::G2::1|Saturday|evening|E Longmeadow Big Y via Union Station', 'pvta::G2::1|Saturday|evening|E Longmeadow Big Y via Mercy-Union Sta'], [
    '1003', '1023', '1042', '1043', '1063', '1103', '1137', '1143', '1197', '1222', '1235', '1270', '1334', '1335', '1905', '1906', '1908', '6002',
    '6284', '6434', '786', '792', '802', '812', '817', '832', '850', '856', '872', '885', '890', '902', '915', '936', '948', '958', '968', '980', '985',
    '986'
  ]),
  ...named(['pvta::G2::0|Saturday|evening|E Springfield via Union Station', 'pvta::G2::0|Saturday|evening|E Springfield via Union Station-Mercy'], [
    '1466', '1467', '1474', '1481', '1495', '1516', '1529', '1530', '1545', '1565', '1585', '1600', '1629', '1655', '1656', '1670', '1687', '1692',
    '1695', '1698', '1700', '1703', '1711', '1717', '1718', '1727', '1733', '1747', '1753', '1757', '1760', '1761', '1763', '1768', '1771', '1772',
    '1775', '1785', '1789', '1791', '6029', '6285'
  ]),
  ...named(['ripta::6::0|Weekday|midday|Kennedy Plaza'], ['11985']),
  ...named(['tor::97::0|Weekday|evening|STONY PT P&R'], ['HAHA', 'MAFA']),
  ...named(['translink::228::1|Sunday|late|Lonsdale Quay'], ['12696', '4062', '4511']),
  // 8:12 AM leaves from 7864 and 8:38 from 9708, and the trips would count one (Strategy, 2027-01-01).
  ...named(['translink::746::1|Weekday|amPeak|Haney Place'], ['7864']),
  ...named(['ttc::329::0|Sunday|amPeak|Exhibition (Princes\' Gates)'], ['1647']),
  // 19 buses leave the card's stops and 2 of them from 9789: main's "4 trips" is too few already, and the trips would say 2 (Strategy, 2027-01-01).
  ...named(['yrt::blue::1|Weekday|evening|Finch GO Bus Terminal - SB'], ['9789']),
]);

/** Whether the line is one of the named ones at a stop the card lists. */
export const keepsWaitByName = (slug: string, shortName: string, row: { directionId?: number | null; day?: string | null; headsign?: string | null }, stopIds: Iterable<string>, period: string): boolean =>
  [...stopIds].some(stop => FEW_BUSES_KEPT_AS_MAIN.has(`${slug}::${shortName}::${row.directionId ?? 0}|${row.day}|${period}|${row.headsign ?? ''}|${stop}`));
