/**
 * CIV-6520 (Strategy, 2026-12-25): where a row's own path would make its card look more frequent, it keeps the words of the stop both paths share.
 * The rows are from dry run 51747613003, with the shared stop's reading from the same run's build of main; the buses are Strategy2's, from the timetables.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHARED_STOP_READING, keepSharedStopWords, keepsSharedCount, keepsSharedWait, keepsSharedWords, lineWaits, withoutOnePathTop } from '../splitPathWords';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../shared/routeCardRows';
import { stopBranchReading } from '../../shared/branchReadings';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import { cardGroupLines } from '../../shared/routeCardRowHelpers';

type Feature = { type: string; geometry: unknown; properties: Record<string, unknown> };
const rows = (agency: string) => (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/split-paths-6520.json'), 'utf8')) as Record<string, Feature[]>)[agency];

/** Each line of the card, by its label, with no word joiners. */
function card(features: Feature[], agency: string, period: string): Record<string, string> {
  const copies = structuredClone(features) as unknown as GeoJSON.Feature[], p = features[0].properties;
  normalizeRouteFilterFeatures(copies as never);
  const route = buildCurrentRoute(`${agency}::${p.routeId}`, { [agency]: { type: 'FeatureCollection', features: copies } }, p.day as never, period as never)!;
  const model = buildRouteCardModel({ routeShortName: route.routeShortName, routeLongName: route.routeLongName, directions: route.directions, directionGroups: buildDirectionGroups(route, period as never), agencyFeatures: copies, period: period as never, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return Object.fromEntries(model.groups.flatMap((g, i) => cardGroupLines(g, i, model.limitedWord, false)).map(l => [l.label, String(l.value).replace(/\u2060/g, '').replace(/\u00a0/g, ' ')]));
}
const both = (agency: string, period: string, line: string) => {
  const features = rows(agency), before = card(features, agency, period)[line];
  keepSharedStopWords(features, agency);
  return [before, card(features, agency, period)[line]];
};

describe('a card never looks more frequent because a row reads its own path (CIV-6520)', () => {
  const flag = process.env.ATLAS_BRANCH_READINGS;
  beforeAll(() => { process.env.ATLAS_BRANCH_READINGS = '1'; });
  afterAll(() => { if (flag === undefined) delete process.env.ATLAS_BRANCH_READINGS; else process.env.ATLAS_BRANCH_READINGS = flag; });

  it('keeps a slowdown the shared stop names (Pace 381, Sunday evening: every 25 or 30 after about 8:30 PM)', () => {
    expect(both('pace-bus', 'evening', 'to 95th/Dan Ryan CTA Station Bay A')).toEqual(['every 21 min until 10:12 PM', 'every 20 min until 8:22 PM, then every 30 min']);
  });
  it('keeps the longer wait where the row falls back to both paths\' buses at its last stop (HRT 26, weekday midday: usual wait 33)', () => {
    expect(both('hrt', 'midday', 'Shared stretch')).toEqual(['every 30 min', 'every 33 min']);
    expect(both('hrt', 'midday', 'to Lynnhaven Mall')).toEqual(['every 30 min', 'every 33 min']);
  });
  it('keeps the branch\'s own reading beside the shared stop\'s, for the stops on its path (Pace 381, Sunday evening)', () => {
    const features = rows('pace-bus'), row = () => features.find(f => f.properties.headsign === '95th/Dan Ryan CTA Station Bay A' && f.properties.splitPathStop != null)!.properties;
    type Piece = { kind: string; index: number; stops?: string[]; periods: Record<string, unknown>; ownPath?: Record<string, unknown> };
    const piece = () => (row().pieceReadings as { pieces: Piece[] }).pieces.find(x => x.kind === 'branch' && x.index === row().stretchIndex)!;
    const own = structuredClone(piece().periods.evening);
    keepSharedStopWords(features, 'pace-bus');
    expect(piece().ownPath).toEqual({ evening: own ?? null });
    expect(piece().periods.evening).not.toEqual(own);
    // The stop card reads the branch's own; the route card reads the shared stop's.
    const at = (ownPath: Record<string, unknown> | undefined) => stopBranchReading([{ pieceReadings: { pieces: [{ ...piece(), stops: ['s'], periods: { evening: { t: 'reading', v: 33 } }, ownPath }] } } as never], 's', 'evening');
    expect(at({ evening: { t: 'limited' } })).toEqual({ periodText: noNumberRowLabel({}) });
    expect(at({ evening: null })).toBeNull();
    expect(at(undefined)).toEqual({ rowHeadway: 33 });
  });
  it('takes the trips by hour too where the figures alone keep an arrival time (HRT 26, weekday morning: 6:55, 7:25, 8:22)', () => {
    expect(both('hrt', 'amPeak', 'to Lynnhaven Mall')).toEqual(['every 30 min from 7:04 AM', 'every 31–44 min']);
  });
  it('keeps the longer wait where the row has a figure of its own (Rochester 22, Saturday morning: waits of 49, 60 and 30)', () => {
    expect(both('rgrta', 'amPeak', 'to Transit Cntr')).toEqual(['every 40 min', 'every 49 min']);
    expect(both('rgrta', 'amPeak', 'Shared stretch')).toEqual(['every 40 min', 'every 42–49 min']);
  });
  it('stays Irregular where the new wait is shorter than any on the row\'s own path (LYNX 08, Saturday morning: its buses are 30 or more apart)', () => {
    const [before, after] = both('lynx', 'amPeak', 'to Regency Village Dr & Vineland Ave');
    expect(before).toBe('every 16 min, with one 32 min gap');
    expect(after).toBe('Irregular');
  });
  it('a kept reading brings back no figure the public file leaves out (LYNX 08, Saturday morning: ten buses, 15 to 17 minutes apart but for one 30)', () => {
    const features = rows('lynx'), p = features.find(f => f.properties[SHARED_STOP_READING])!.properties, stretch = card(features, 'lynx', 'amPeak')['Shared stretch'];
    // As the pipeline has it there: the sections file took these off the row, not off this copy.
    Object.assign((p[SHARED_STOP_READING] as { tail: object }).tail, { period: { amPeak: 30, midday: 30 }, noRegular: ['late'] });
    keepSharedStopWords(features, 'lynx');
    for (const f of features) for (const t of (f.properties.stretchMeta as { tails: object[] }).tails) { expect(t).not.toHaveProperty('period'); expect(t).not.toHaveProperty('noRegular'); }
    expect(stretch).toBe('every 16 min, with one 32 min gap');
    expect(card(features, 'lynx', 'amPeak')['Shared stretch']).toBe(stretch);
  });
  it('the Shared stretch line keeps its words apart from its row (GCRTA 51, Saturday late: Parma\'s four buses are 28 to 32 minutes apart)', () => {
    expect(both('gcrta', 'late', 'Shared stretch')).toEqual(['every 39–58 min', 'every 58 min']);
    expect(both('gcrta', 'late', 'to Parma TC')).toEqual(['Irregular', 'every 30 min until 12:22 AM']);
  });
  it('a row with no number keeps the wait where buses reach its last stop evenly on both paths (CamTran 7: every 60, and every 120 on each path)', () => {
    expect(both('camtran', 'midday', 'to Tanneryville')).toEqual(['Irregular', 'every 60 min']);
  });
  it('never a top end from one path alone (Mata 36, Sunday midday: "every 61–120 min", where buses come every 57 or 63)', () => {
    expect(both('mata', 'midday', 'to Centennial Dr @ Hacks Cross Rd')).toEqual(['Irregular', 'every 61 min']);
  });
  it('never a wait shorter than every wait at its last stop (LA Metro 236, weekday morning: "every 31", buses 62 to 65 apart)', () => {
    expect(both('lacmta', 'amPeak', 'to Sylmar Station')).toEqual(['Irregular', 'Irregular']);
  });
  it('an uneven row keeps a line that names its slowdown and covers every wait (Citilink 4WL: leaves the shared stop at 3:22, 3:52, 4:22, 4:52, 5:52, 6:52)', () => {
    const line = 'every 30 min until 4:52 PM, then every 60 min';
    expect(both('citilink-fw', 'pmPeak', 'to Central Station - Bay C')).toEqual(['Irregular', line]);
  });
  it('never one number for uneven waits (LA Metro 235 to Balboa, weekday evening: "every 41", waits of 28, 28, 27, 54 and 58)', () => {
    expect(both('lacmta', 'evening', 'to Balboa / Moorpark')).toEqual(['Irregular', 'Irregular']);
  });
  it('a row with no number keeps a count of 1 to 3 trips, never one that leaves out a bus on the other path (RIPTA 27, Sunday evening: 3 reach Kennedy Plaza)', () => {
    expect(both('seat-ct', 'amPeak', 'to Hamilton Ave via Norwich TC')).toEqual(['Irregular', '3 trips from 6–9 AM']);
    expect(both('ripta', 'evening', 'to Kennedy Plaza')).toEqual(['Irregular', 'Irregular']);
  });
  it('a kept line stays on its own row, never on one for buses that start partway (MCTS 30, Sunday late: "from Kenwood & Prospect")', () => {
    expect(both('mcts', 'late', 'to Downtown')).toEqual(['Irregular', 'every 33 min']);
    expect(both('mcts', 'late', 'from Kenwood & Prospect')).toEqual(['Irregular', 'Irregular']);
  });
  it('legitimate: a slower line on the row\'s own path stays (TriMet 6, weekday evening: every 28 to 30, where main said every 15)', () => {
    expect(both('trimet', 'evening', 'to Jantzen Beach Main Stop')).toEqual(['every 29 min until 10:08 PM', 'every 29 min until 10:08 PM']);
  });
  it('never publishes the shared stop\'s reading', () => {
    for (const agency of ['pace-bus', 'hrt', 'trimet']) {
      const features = rows(agency);
      expect(features.some(f => SHARED_STOP_READING in f.properties)).toBe(true);
      keepSharedStopWords(features, agency);
      expect(features.some(f => SHARED_STOP_READING in f.properties)).toBe(false);
    }
  });
});

describe('keepsSharedWords (CIV-6520)', () => {
  it('a shorter wait, comparing each end; never a range that shows more of the wait', () => {
    expect(keepsSharedWords('every 15–16 min', 'every 15–30 min')).toBe(true);
    expect(keepsSharedWords('every 39–58 min', 'every 58 min')).toBe(true);
    expect(keepsSharedWords('every 13–25 min', 'every 14 min')).toBe(false);
    expect(keepsSharedWords('every 24 min until 10:23 AM, then every 35 min', 'every 29 min')).toBe(false);
    expect(keepsSharedWords('every 30 min', 'every 30 min')).toBe(false);
    expect(keepsSharedWords('Irregular', 'every 30 min')).toBe(false);
  });
  it('a dropped slowdown only in the same tier, give or take 5%', () => {
    expect(keepsSharedWords('every 21 min until 10:12 PM', 'every 20 min until 8:22 PM, then every 30 min')).toBe(true);
    expect(keepsSharedWords('every 29 min until 10:08 PM', 'every 15 min until 9:51 PM, then every 33 min')).toBe(false);
  });
  it('not where the shared stop\'s line starts before the row\'s own first bus (Pace 381 to Moraine Valley, Sunday: 7:08)', () => {
    expect(keepsSharedWords('every 15 min from 7:08 AM', 'every 16 min from 6:41 AM', 428)).toBe(false);
    expect(keepsSharedWords('every 15 min from 6:45 AM', 'every 16 min from 6:41 AM', 400)).toBe(true);
  });
  it('a wait where the shared stop has none stays, unless no bus on the row\'s own path comes that often', () => {
    expect(keepsSharedWords('every 16 min, with one 32 min gap', 'Irregular', undefined, 30)).toBe(true);
    expect(keepsSharedWords('every 36–41 min', 'Irregular', undefined, 40)).toBe(false);
    expect(keepsSharedWords('every 16 min', 'Irregular')).toBe(false);
  });
  it('reads the longest wait a line names anywhere, and never a clock time', () => {
    expect(lineWaits('every 17 min, with gaps of 29 and 33 min')).toMatchObject({ low: 17, high: 33 });
    expect(lineWaits('At 7:18 AM, then every 10 min from 7:38 AM')).toMatchObject({ low: 10, high: 10, slows: false, from: 458 });
    expect(lineWaits('3 trips from 3–7 PM')).toBeNull();
  });
});

describe('a row with no number takes the shared stop\'s line (CIV-6520; Strategy, 2026-12-25)', () => {
  const none = { value: 'Irregular' }, every = (value: string) => ({ value });
  it('only where buses reach the last stop evenly: within 5 minutes, or a quarter of the shortest wait', () => {
    expect(keepsSharedWait(none, every('every 60 min'), { low: 60, high: 75, buses: 5 })).toBe(true);
    expect(keepsSharedWait(none, every('every 60 min'), { low: 60, high: 76, buses: 5 })).toBe(false);
    expect(keepsSharedWait(none, every('every 15 min'), { low: 12, high: 17, buses: 17 })).toBe(true);
    expect(keepsSharedWait(none, every('every 15 min'), { low: 12, high: 18, buses: 17 })).toBe(false);
  });
  it('never a shorter wait than any there, nor where the data has none', () => {
    expect(keepsSharedWait(none, every('every 31 min'), { low: 62, high: 65, buses: 3 })).toBe(false);
    expect(keepsSharedWait(none, every('every 60 min'), undefined)).toBe(false);
    expect(keepsSharedWait(none, every('every 60 min'), { low: 60, high: 60, buses: 1 })).toBe(false);
  });
  it('uneven waits only where the line names its slowdown and covers them all (Citilink 4WL, weekday afternoon: five waits of 30, then 60)', () => {
    const waits = { low: 30, high: 60, buses: 6 };
    expect(keepsSharedWait(none, every('every 30 min until 4:52 PM, then every 60 min'), waits)).toBe(true);
    expect(keepsSharedWait(none, every('every 30 min'), waits)).toBe(false);
    expect(keepsSharedWait(none, every('every 30 min until 4:52 PM, then every 45 min'), waits)).toBe(false);
    expect(keepsSharedWait(none, every('every 41 min until 9:03 PM, then every 62 min'), waits)).toBe(false);
  });
  it('never in place of the row\'s own wait or count', () => {
    expect(keepsSharedWait(every('every 120 min'), every('every 60 min'), { low: 60, high: 60, buses: 6 })).toBe(false);
    expect(keepsSharedWait({ value: '2 trips from 7–9 AM', trips: 2 }, every('every 60 min'), { low: 60, high: 60, buses: 6 })).toBe(false);
    expect(keepsSharedCount({ value: '2 trips from 7–9 AM', trips: 2 }, { trips: 3 })).toBe(false);
  });
  it('a range keeps a top end the last stop has, give or take what counts as even, and loses a longer one', () => {
    const range = (low: number | undefined, headway: number, headwayLabel?: string) => ({ value: { displayH: headway, headway, shownHeadway: headway, trunkHeadway: low, headwayLabel }, singleLine: true, valueEnd: false }) as never;
    const top = (line: never, high: number) => withoutOnePathTop(line, { low: 57, high, buses: 6 }).value.headway;
    expect(top(range(61, 120), 63)).toBe(61);
    expect(top(range(61, 75), 60)).toBe(75);
    expect(top(range(61, 76), 60)).toBe(61);
    expect(top(range(undefined, 120), 63)).toBe(120);
    expect(top(range(61, 120, 'every 61 min until 5:20 PM'), 63)).toBe(120);
    expect(withoutOnePathTop(range(61, 120), undefined).value.headway).toBe(120);
  });
  it('counts of 1 to 3 trips only', () => {
    expect([1, 3, 4, undefined].map(trips => keepsSharedCount(none, { trips }))).toEqual([true, true, false, false]);
  });
});
