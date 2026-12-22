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
import { estimatedMinutesOfCardText } from '../../../../shared/routeEstimatedMinutes';
import { RouteCardRows } from '../panels/RouteCardHeadway';
import { buildRouteCardModel } from '../../../../shared/routeCardRows';
import { liveCardEstimatedOf } from '../../../../shared/liveScheduledHeadway';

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
  it('the route card and the MCP ask one function, which reads the edge that wrote the words', () => {
    expect(estimatedMinutesOfCardText([row({ from: 745, every: 36, est: [745, 681] })], 'midday', 'every 36 min from 12:25 PM')).toEqual([745, 681]);
    expect(estimatedMinutesOfCardText([row({ from: 745, every: 36, est: [745] })], 'midday', 'every 20 min from 12:25 PM')).toBeUndefined();
  });
  it('both cards draw their clock words through markEstimatedTimes', () => {
    const src = (f: string) => readFileSync(join(__dirname, f), 'utf8');
    expect(src('../cardUi/badges.tsx')).toContain('badgeWords');
    expect(src('../cardUi/estimatedTimes.tsx')).toContain('markEstimatedTimes');
    expect(src('../RouteDirectionRow.tsx')).toContain('estimatedTimes={estimatedTimes}');
    expect(src('../panels/StopRouteGroup.tsx')).toContain('estimatedTimes=');
    expect(src('../panels/RouteCardHeadway.tsx')).toContain('estimatedTimes={estimatedOf?.(');
  });
});

describe('only the edge that wrote the words marks them (CIV-6221)', () => {
  const same = { from: 745, every: 36 };
  it('two rows with the same minutes, only one flagged: only that row reads "about"', () => {
    const a = { ...row({ ...same, est: [745] }), directionId: 1, headsign: 'A' } as unknown as ShapeProperties;
    const b = { ...row({ ...same }), directionId: 1, headsign: 'B' } as unknown as ShapeProperties;
    // The words are equal, so a time flagged on one edge and not the other is not marked: a false "about" is the worse mistake.
    expect(estimatedMinutesOfCardText([a, b], 'midday', 'every 36 min from 12:25 PM')).toBeUndefined();
    expect(estimatedMinutesOfCardText([a], 'midday', 'every 36 min from 12:25 PM')).toEqual([745]);
    expect(estimatedMinutesOfCardText([b], 'midday', 'every 36 min from 12:25 PM')).toBeUndefined();
  });
  it('a time flagged for one edge is not marked in another edge\'s words', () => {
    const rows = [row({ from: 745, every: 36, est: [745] }), { ...row({ from: 745, every: 20 }), directionId: 0 } as unknown as ShapeProperties];
    expect(estimatedMinutesOfCardText(rows, 'midday', 'every 20 min from 12:25 PM')).toBeUndefined();
    expect(estimatedMinutesOfCardText(rows, 'midday', 'every 36 min from 12:25 PM')).toEqual([745]);
  });
  it('Studio Live rows mark the flagged time, the same function as the map card', () => {
    const r = row({ from: 745, every: 36, est: [745] });
    const model = buildRouteCardModel({ directions: [r], routeShortName: '99', routeLongName: null, directionGroups: buildDirectionGroups({ directions: [r] }, 'midday'), agencyFeatures: [], period: 'midday', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
    const estimatedOf = (t: string) => estimatedMinutesOfCardText([r], 'midday', t);
    render(<RouteCardRows model={model} reportRef={{ current: null }} estimatedOf={estimatedOf} />);
    expect(marked()).toEqual(['about 12:25 PM']);
    cleanup();
    render(<RouteCardRows model={model} reportRef={{ current: null }} />);
    expect(marked()).toEqual([]);
    expect(typeof liveCardEstimatedOf(undefined, 'ttc', '99')).toBe('function');
    expect(liveCardEstimatedOf(undefined, 'ttc', '99')('every 36 min from 12:25 PM')).toBeUndefined();
  });
  it('the Studio Live page hands RouteCardRows the same estimate', () => {
    expect(readFileSync(join(__dirname, '../../../apps/studio/RouteRightNow.tsx'), 'utf8')).toContain('estimatedOf={estimatedOf}');
  });
});
