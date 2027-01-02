import { describe, expect, it } from 'vitest';
import { loadStopCardCode, stopCardRows } from '../../scripts/audit/stopCardDiffs';
import type { AgencyStopEdges } from '../stopEdges';
import { TRIPS_KEPT_AS_WAIT } from '../tripsKeptAsWait';
import cards from './fixtures/trips-kept-as-wait-6924.json';

// One stop of each agency, as the January 4, 2027 practice run built it.
type Card = { features: GeoJSON.Feature[]; edges: AgencyStopEdges };
const code = await loadStopCardCode();
const words = (agency: keyof typeof cards, line: string, change: (card: Card) => void = () => {}) => {
  const card = structuredClone(cards[agency]) as unknown as Card;
  change(card);
  return [...stopCardRows(code, agency, card.features, card.edges).get(line)?.values() ?? []].map(r => r.words.replace(/\u2060/g, '').replace(/\s/g, ' '));
};
const withoutHours = (card: Card) => { delete card.edges.leaving; };
const withoutNames = <T>(read: () => T): T => {
  const names = TRIPS_KEPT_AS_WAIT as Set<string>, kept = [...names];
  names.clear();
  try { return read(); } finally { kept.forEach(name => names.add(name)); }
};

describe('CIV-6924: a stop card line keeps its wait where its trips may be fewer than leave', () => {
  it('LIRR to Babylon at Woodside, weekday 7-11 PM: 6 trains leave, 3 of them on a path Atlas doesn\'t draw through the stop', () => {
    expect(words('lirr', '1|Weekday|evening|Babylon')).toEqual(['every 90 min']);
    expect(words('lirr', '1|Weekday|evening|Babylon', withoutHours)).toEqual(['3 trips from 7–11 PM']);
  });
  it('GPTC R1 at stop 8, weekday midday: each bus passes twice, so 6 leave', () => {
    expect(words('gptc', 'R1|Weekday|midday|Roundtrip')).toEqual(['every 120 min']);
    expect(words('gptc', 'R1|Weekday|midday|Roundtrip', withoutHours)).toEqual(['3 trips from 10 AM–3 PM']);
  });
  it('Omaha 106 to 22nd & Cuming NE at 9606, weekday 3-7 PM: 4 leave', () => {
    expect(words('omahametro', '106|Weekday|pmPeak|22nd & Cuming NE')).toEqual(['every 75 min']);
    expect(words('omahametro', '106|Weekday|pmPeak|22nd & Cuming NE', withoutHours)).toEqual(['3 trips from 4–7 PM']);
  });
  it('says the trips where the stop\'s file has no more than they count: TARTA 10 at Superior & Elm, Saturday 3-7 PM', () => {
    expect(words('tarta', '10|Saturday|pmPeak|Amazon Rossford')).toEqual(['3 trips from 3–7 PM']);
  });
  it.each([
    ['riverside', '8|Weekday|amPeak|Wildomar & Lake Elsinore', 'every 64 min', '3 trips from 6–9 AM'],
    ['stjoseph-mo', '4|Weekday|amPeak|DT Transfer Center', 'every 53 min', '3 trips from 6–8 AM'],
    ['vvta', '64|Weekday|pmPeak|Super Target / Main + Cataba via Escondido', 'every 105 min', '3 trips from 3–7 PM'],
  ] as const)('%s %s keeps it by name, and needs the name', (agency, line, wait, trips) => {
    expect(words(agency, line)).toEqual([wait]);
    expect(withoutNames(() => words(agency, line))).toEqual([trips]);
  });
  it('names each line with its stop', () => {
    for (const name of TRIPS_KEPT_AS_WAIT) expect(name.split('|')).toHaveLength(5);
  });
});
