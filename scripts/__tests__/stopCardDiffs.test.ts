import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareSides, readSide, renderSummary } from '../audit/compare-dry-runs.js';
import { diffStopCards, loadStopCardCode, STOP_CARD_PERIODS, stopCardRows, type StopCardCode } from '../audit/stopCardDiffs.js';

// One route on a Weekday with two stops, and a stand-in card that gives each stop one row to Downtown.
const ROW = { routeId: '110', routeShortName: '110', day: 'Weekday', directionId: 0, headsign: 'Downtown', stopOrder: ['s1', 's2'] };
const collection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: ROW, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }] };
type Read = { every: number | null; trips?: string };
const card = (at: (stop: string) => Read): StopCardCode => ({
  build: (({ siblingIdsByAgency, period }) => {
    const stop = [...Object.values(siblingIdsByAgency)[0]][0];
    if (period !== 'midday') return [];
    const r = at(stop);
    return [{ shortName: '110', branches: [{ headsign: 'Downtown', rowHeadway: r.every, tripsText: r.trips }] }];
  }) as unknown as StopCardCode['build'],
  rowHeadway: ((b: { rowHeadway: number | null }) => b.rowHeadway) as unknown as StopCardCode['rowHeadway'],
  normalize: () => undefined,
});
const same = card(() => ({ every: 30, trips: '6 trips from 7–10 PM' }));
// CIV-6452: trip words show only on a row with no number (stopRowWords), so a words-only change is one there.
const sameWords = card(() => ({ every: null, trips: '6 trips from 7–10 PM' }));
const rows = (code: StopCardCode) => stopCardRows(code, 'rtcsnv', collection.features as never, null);

describe('stop-card changes in the dry-run compare (CIV-4743)', () => {
  it('builds every stop on the route in every period', () => {
    const asked: string[] = [];
    stopCardRows({ ...same, build: ((a: { siblingIdsByAgency: Record<string, Set<string>>; period: string }) => { asked.push(`${[...a.siblingIdsByAgency.rtcsnv][0]}|${a.period}`); return []; }) as unknown as StopCardCode['build'] }, 'rtcsnv', collection.features as never, null);
    expect(asked).toHaveLength(2 * STOP_CARD_PERIODS.length);
  });

  it('CIV-7634: reads a stop only a joined branch serves, which is on no stop list (Pace 808 at Church/Madison)', () => {
    const joined = [{ ...collection.features[0], properties: { ...ROW, stopHeadways: { s1: 30, b1: 58 }, stopPeriodCoverageHeadways: { b2: { midday: 58 } } } }];
    const at = (code: StopCardCode) => stopCardRows(code, 'pace-bus', joined as never, null);
    const { diffs } = diffStopCards('pace-bus', at(same), at(card(stop => ({ every: stop.startsWith('b') ? null : 30, trips: '6 trips from 7–10 PM' }))));
    expect(diffs.map(d => d.what)).toEqual(['2 stops figure (e.g. stop b1)']);
  });

  it('reports nothing when the rows are the same', () => {
    expect(diffStopCards('rtcsnv', rows(same), rows(same))).toEqual({ diffs: [], rows: 0 });
  });

  it('groups a destination\'s changed stops, telling a figure change from a words-only one (CIV-4223: "6 trips" read 8)', () => {
    const words = diffStopCards('rtcsnv', rows(sameWords), rows(card(() => ({ every: null, trips: '8 trips from 7–11 PM' }))));
    expect(words.rows).toBe(2);
    expect(words.diffs).toEqual([{ kind: 'stop cards', slug: 'rtcsnv', where: '110 Weekday to Downtown, midday', what: '2 stops words only (e.g. stop s1)', base: '6 trips from 7–10 PM', change: '8 trips from 7–11 PM' }]);
    const figure = diffStopCards('rtcsnv', rows(same), rows(card(stop => ({ every: stop === 's2' ? 25 : 30, trips: '6 trips from 7–10 PM' }))));
    expect(figure.diffs.map(d => d.what)).toEqual(['1 stop figure (e.g. stop s2)']);
  });

  // CIV-5703: the summary table read stop figures 0 while its stop-card rows said "stops figure"; a figure change now
  // counts under stop figures, so the table matches the rows listed there. Words-only changes stay stop cards.
  it('CIV-5703: a stop-card figure change counts under stop figures in the summary table', () => {
    const figure = diffStopCards('rtcsnv', rows(same), rows(card(stop => ({ every: stop === 's2' ? 25 : 30, trips: '6 trips from 7–10 PM' }))));
    expect(figure.diffs.map(d => [d.kind, d.what])).toEqual([['stop figures', '1 stop figure (e.g. stop s2)']]);
    const md = renderSummary(figure.diffs, { compared: 1 });
    expect(md).toContain('| stop figures | 1 | 1 |');
    expect(md).toContain('### Stop figures: 1 change in 1 agency');
    expect(md).not.toContain('| stop cards | 1 | 1 |');
    // A group with both kinds of change lists one row of each kind, and still counts every changed stop row.
    const mixed = diffStopCards('rtcsnv', rows(sameWords), rows(card(stop => stop === 's2' ? { every: 25, trips: '6 trips from 7–10 PM' } : { every: null, trips: '8 trips from 7–11 PM' })));
    expect(mixed.diffs.map(d => [d.kind, d.what, d.base, d.change])).toEqual([
      ['stop figures', '1 stop figure (e.g. stop s2)', '6 trips from 7–10 PM', 'every 25'],
      ['stop cards', '1 stop words only (e.g. stop s1)', '6 trips from 7–10 PM', '8 trips from 7–11 PM'],
    ]);
    expect(mixed.rows).toBe(2);
  });

  it('CIV-6792: a figure that gains its hours shows both card texts, never "no figure"', () => {
    const hours = diffStopCards('cta', rows(card(() => ({ every: 10 }))), rows(card(() => ({ every: null, trips: 'every 10 min until 7:50 AM' }))));
    expect(hours.diffs.map(d => [d.base, d.change])).toEqual([['every 10', 'every 10 min until 7:50 AM']]);
  });

  it('builds each side with its own code, and says so when both use this checkout\'s', () => {
    const root = mkdtempSync(join(tmpdir(), 'cards-'));
    for (const side of ['base', 'change']) {
      mkdirSync(join(root, side, 'agencies'), { recursive: true });
      writeFileSync(join(root, side, 'agencies', 'rtcsnv.json'), JSON.stringify(collection));
    }
    const base = readSide(join(root, 'base'));
    const change = readSide(join(root, 'change'));
    const own = compareSides(base, change, undefined, { base: sameWords, change: card(() => ({ every: null, trips: '8 trips from 7–11 PM' })) });
    expect(own.diffs.filter(d => d.kind === 'stop cards')).toHaveLength(1);
    expect(own.notes.join(' ')).toContain('Stop cards: 2 stop rows changed');
    expect(compareSides(base, change, undefined, { base: same, change: same, sameCode: true }).notes.join(' ')).toContain('no --base-src');
    expect(compareSides(base, change).notes.join(' ')).toContain('Stop cards: not compared');
  });

  it('loads the real stop-card code, which builds no row for an agency with no routes', async () => {
    const real = await loadStopCardCode();
    expect(stopCardRows(real, 'rtcsnv', [], null).size).toBe(0);
  });
});
