// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../hooks/useIntervalStats';
import { RouteCardHeadway } from '../panels/RouteCardHeadway';
import StopRouteGroup from '../panels/StopRouteGroup';
import type { StopBranch } from '../panels/StopCard';
import { buildDirectionGroups } from '../../../../shared/routeCardDirectionGroups';
import { routeLabels } from '../../../../shared/format';
import { ESTIMATED_TIME_HINT } from '../../../../shared/noticeCopy';
import { estimatedOfEdge } from '../../../../shared/routeEstimatedMinutes';
import { RouteCardRows } from '../panels/RouteCardHeadway';
import { buildRouteCardModel } from '../../../../shared/routeCardRows';
import { cardPeriodFor } from '../../../../mcp/atlasData/cardLines';
import { estimatedLinesShown } from '../../../../mcp/toolHelpers';

// CIV-6221 (Ryan, 2026-12-20, picked 1): every stop time Atlas worked out reads "about 12:25 PM" with the shared hint, on the
// route card as on the stop card; a time the feed gave stays as it is. Fixture: a real row with the Lynx route 26 weekday midday
// edge as published (from 745 = 12:25 PM, est [745, 681]); 681 (11:21 AM) is flagged but not on the card, the other times are not.
afterEach(cleanup);
const fixture = JSON.parse(readFileSync(join(__dirname, '../../../utils/__tests__/fixtures/translink-99-weekday-east-5417.json'), 'utf8')) as ShapeProperties;
const row = (edge: Record<string, unknown>) => ({ ...fixture, rowMeasuringStopEdge: { midday: edge }, rowPeriodEdge: { midday: edge } }) as unknown as ShapeProperties;
const renderCard = (directions: ShapeProperties[]) => render(
  <RouteCardHeadway
    currentRoute={{ routeShortName: '99', routeLongName: null, directions }}
    routeSlug="translink" routeAgency={undefined} setSelectedAgencySlug={undefined} setSelectedRoute={() => {}}
    maxHeadway={Infinity} period="midday" setPeriod={() => {}} directionGroups={buildDirectionGroups({ directions }, 'midday')}
    hideSpan={false} routeIsStale={false} selectedRouteOutOfFilter={false} expDateStr="" hoveredBranch={null} setHoveredBranch={() => {}}
  />,
);
const text = () => (document.body.textContent ?? '').replace(/\u00a0/g, ' ');
const marked = () => screen.queryAllByRole('button', { name: /^about \d/ }).map(h => h.textContent?.replace(/\u00a0/g, ' '));

describe('route card times Atlas worked out (CIV-6221)', () => {
  it('Lynx-like: the worked-out from time reads "about 12:25 PM" with the hint', () => {
    renderCard([row({ from: 745, every: 36, before: 64, est: [745, 681] })]);
    expect(text()).toContain('about 12:25 PM');
    const hints = screen.getAllByRole('button', { name: /^about 12:25/ });
    fireEvent.focus(hints[0]);
    expect(screen.getByRole('tooltip').textContent).toBe(ESTIMATED_TIME_HINT);
  });
  it('a card with no worked-out times reads as before', () => {
    renderCard([row({ from: 745, every: 36, before: 64 })]);
    expect(text()).toContain('12:25 PM');
    expect(text()).not.toContain('about');
    expect(marked()).toEqual([]);
  });
  it('marks only the flagged time of two', () => {
    renderCard([row({ from: 745, until: 1200, every: 36, est: [1200] })]);
    expect(marked().every(t => t === 'about 8 PM')).toBe(true);
    expect(marked().length).toBeGreaterThan(0);
    expect(text()).toContain('12:25 PM');
    expect(text()).not.toContain('about 12:25');
  });
});

describe('stop card and route card both mark worked-out times (CIV-6221 guard)', () => {
  const branch = (periodText: string, estimatedMinutes?: number[]): StopBranch => ({
    rKey: 'x::29', headsign: 'Exhibition', directionId: 0, periodText,
    service: { byPeriod: { midday: 29 } } as unknown as StopBranch['service'], rowHeadway: 29, ...(estimatedMinutes ? { estimatedMinutes } : {}),
  });
  const stop = (b: StopBranch) => render(<StopRouteGroup shortName="29" label={routeLabels({ shortName: '29', longName: 'Dufferin' })} longName="Dufferin" branches={[b]} period="midday" onOpenRoute={() => {}} />);
  it('each flagged clock time reads "about" on both cards and an unflagged one does not', () => {
    stop(branch('every 29 min from 12:25 PM until 8:04 PM', [745]));
    expect(marked()).toEqual(['about 12:25 PM']);
    expect(text()).toContain('until 8:04 PM');
    cleanup();
    renderCard([row({ from: 745, until: 484 + 60 * 12, every: 29, est: [745] })]);
    expect(marked()).toEqual(['about 12:25 PM']);
  });
  it('a line takes its worked-out minutes from the edge that wrote its words', () => {
    expect(estimatedOfEdge({ est: [745, 681] })).toEqual([745, 681]);
    expect(estimatedOfEdge({ est: [] })).toBeUndefined();
    expect(estimatedOfEdge({})).toBeUndefined();
    expect(estimatedOfEdge(undefined)).toBeUndefined();
  });
  it('both cards draw their clock words through markEstimatedTimes', () => {
    const src = (f: string) => readFileSync(join(__dirname, f), 'utf8');
    expect(src('../cardUi/badges.tsx')).toContain('badgeWords');
    expect(src('../cardUi/estimatedTimes.tsx')).toContain('markEstimatedTimes');
    expect(src('../RouteDirectionRow.tsx')).toContain('estimatedTimes={estimatedTimes}');
    expect(src('../panels/StopRouteGroup.tsx')).toContain('estimatedTimes=');
    expect(src('../panels/RouteCardHeadway.tsx')).toContain('estimatedTimes={shown.value.estimated}');
  });
});

describe('only the edge that wrote the words marks them (CIV-6221, CIV-6523)', () => {
  const same = { from: 745, every: 36 };
  const two = () => [
    { ...row({ ...same, est: [745] }), directionId: 0, headsign: 'A' } as unknown as ShapeProperties,
    { ...row({ ...same }), directionId: 1, headsign: 'B' } as unknown as ShapeProperties,
  ];
  const modelOf = (directions: ShapeProperties[]) => buildRouteCardModel({ directions, routeShortName: '99', routeLongName: null, directionGroups: buildDirectionGroups({ directions }, 'midday'), agencyFeatures: [], period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  const lineValues = (directions: ShapeProperties[]) => modelOf(directions).groups.flatMap(g => g.rows.map(r => r.display(null).value));
  it('two edges with identical words, one flagged: only that line carries minutes', () => {
    const lines = lineValues(two());
    const worded = lines.filter(v => v.edgeText?.includes('12:25 PM'));
    expect(worded.length).toBe(2);
    expect(worded.map(v => v.estimated)).toEqual([[745], undefined]);
  });
  it('the route card marks the flagged line and not the line with the same words', () => {
    render(<RouteCardRows model={modelOf(two())} reportRef={{ current: null }} />);
    expect(marked()).toEqual(['about 12:25 PM']);
    expect(text().match(/12:25 PM/g)?.length).toBe(2);
  });
  it('the same two lines swapped mark the other one: the mark follows the edge, not the order', () => {
    const [a, b] = two();
    const lines = lineValues([b, a]);
    expect(lines.filter(v => v.edgeText?.includes('12:25 PM')).map(v => v.estimated)).toEqual([undefined, [745]]);
  });
  it('no flagged edge anywhere: no line carries minutes and nothing reads "about"', () => {
    const rows = [{ ...row({ ...same }), directionId: 0, headsign: 'A' }, { ...row({ ...same }), directionId: 1, headsign: 'B' }] as unknown as ShapeProperties[];
    expect(lineValues(rows).every(v => v.estimated === undefined)).toBe(true);
    render(<RouteCardRows model={modelOf(rows)} reportRef={{ current: null }} />);
    expect(marked()).toEqual([]);
  });
  it('Studio Live draws the same rows through RouteCardRows, with no estimate of its own', () => {
    expect(readFileSync(join(__dirname, '../../../apps/studio/RouteRightNow.tsx'), 'utf8')).not.toContain('estimatedOf');
    expect(readFileSync(join(__dirname, '../../../apps/studio/RouteRightNow.tsx'), 'utf8')).toContain('<RouteCardRows model={model}');
  });
  it('the MCP\'s lines carry the same minutes and its note appears only for the flagged line', () => {
    const [a, b] = two();
    const lines = (rows: ShapeProperties[]) => cardPeriodFor({ rows } as never, 'midday').cardLines;
    const flagged = lines([a, b]).flatMap(d => d.lines).filter(l => l.value.includes('12:25 PM'));
    expect(flagged.map(l => l.estimated)).toEqual([[745], undefined]);
    const est = { all: false, spans: [] as number[] };
    expect(estimatedLinesShown(est, [{ period: 'midday', cardLines: lines([a, b]) }], [])).toBe(true);
    expect(estimatedLinesShown(est, [{ period: 'midday', cardLines: lines([b]) }], [])).toBe(false);
  });
});

describe('tail lines read from the pieces (CIV-6523)', () => {
  // A trunk tail flagged by the pipeline (est) and a branch tail with the very same words that is not: only the flagged one reads "about".
  const tail = (est?: number[]) => ({ t: 'tail', v: 72, every: 28, until: 1200, ...(est ? { est } : {}) });
  const pieceReadings = { pieces: [
    { kind: 'trunk', index: 0, stopCount: 11, refStop: 'A', periods: { midday: tail([1200]) } },
    { kind: 'branch', index: 0, stopCount: 3, refStop: 'B', periods: { midday: tail() } },
  ] };
  const named = (headsign: string, stretchRole: string, stretchIndex: number) => ({
    routeId: '8', routeShortName: '8', directionId: 0, headsign, tier: '30', headway: 28,
    headwayByPeriod: { midday: 28 }, stretchNamedRow: true, stretchRole, stretchIndex, pieceReadings,
  }) as unknown as ShapeProperties;
  const model = () => {
    const directions = [named('Main End', 'main', 0), named('Branch End', 'tail', 0)];
    return buildRouteCardModel({
      directions, routeShortName: '8', routeLongName: null, directionGroups: [{ dirId: 0, realTier: directions, span: [] }],
      period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false, branchReadings: true,
    });
  };
  it('a tail line takes its minutes from its flagged piece, and a same-worded unflagged piece has none', () => {
    const g = model().groups[0];
    const values = [...(g.shared ? [{ text: g.shared.edgeText, estimated: g.shared.estimated }] : []), ...g.rows.map(r => { const v = r.display(null).value; return { text: v.edgeText, estimated: v.estimated }; })];
    const tails = values.filter(v => v.text?.includes('until 8 PM'));
    expect(tails.length).toBeGreaterThanOrEqual(2);
    expect(tails.filter(v => v.estimated != null).every(v => v.estimated![0] === 1200)).toBe(true);
    expect(tails.some(v => v.estimated == null)).toBe(true);
    expect(tails.some(v => v.estimated != null)).toBe(true);
  });
  it('the card reads "about 8 PM" on the flagged tail line only', () => {
    render(<RouteCardRows model={model()} reportRef={{ current: null }} />);
    expect(marked()).toEqual(['about 8 PM']);
    expect(text().match(/until (about )?8 PM/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
