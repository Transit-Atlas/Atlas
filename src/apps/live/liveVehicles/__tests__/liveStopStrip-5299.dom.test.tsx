// CIV-5299 (Ryan: "But 1"): on each 15 s update the vehicle card changes smoothly: a stop new to the strip slides in, a
// stop that turns from next into left keeps its row, and nothing animates on the first draw. CIV-6092: no scroll box, stop
// names at the card's text size, and the last three stops then "Show all stops".
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LiveStopStrip } from '../LiveStopStrip';
import { LiveVehicleCard } from '../LiveVehicleCard';
import { stopPatternsByMapDirection, vehicleStopKeys, type VehicleCardStop } from '../../../../../shared/vehicleCardModel';
import { LIVE_CARD_CHANGE_MS } from '../../../../../shared/rules/live';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';
import type { RouteAnalysisPatterns } from '../../../../../shared/liveTypes';

const left = (name: string): VehicleCardStop => ({ name, value: 'On time', status: 'on_time' });
const next = (name: string): VehicleCardStop => ({ name, value: null, status: null, next: true, label: 'Next stop' });
const colour = () => undefined;
const rows = (c: HTMLElement) => [...c.querySelectorAll('li')];
const anim = (li: Element) => (li as HTMLElement).style.animation;

describe('vehicleStopKeys', () => {
  it('keeps a stop\'s key when it turns from next into left, and tells repeated names apart', () => {
    expect(vehicleStopKeys([left('A'), next('B')])[1]).toBe(vehicleStopKeys([left('A'), left('B'), next('C')])[1]);
    expect(new Set(vehicleStopKeys([left('Loop'), left('X'), next('Loop')])).size).toBe(3);
  });
});

describe('LiveStopStrip (CIV-5299 smooth changes)', () => {
  it('draws the first time at once, then slides in only the new stop, at the shared timing', () => {
    const { container, rerender } = render(<LiveStopStrip stops={[left('A'), next('B')]} colour={colour} />);
    expect(rows(container).map(anim)).toEqual(['', '']);
    rerender(<LiveStopStrip stops={[left('A'), left('B'), next('C')]} colour={colour} />);
    const after = rows(container).map(anim);
    expect(after[0]).toBe('');
    expect(after[1]).toBe('');
    expect(after[2]).toContain('live-slide-in');
    expect(after[2]).toContain(`${LIVE_CARD_CHANGE_MS}ms`);
  });
  it('CIV-6092 guard: no scroll box, card text size, last three stops then Show all', () => {
    const { container } = render(<LiveStopStrip stops={[left('A'), left('B'), left('C'), left('D'), left('E'), next('F')]} colour={colour} />);
    const strip = container.querySelector('[data-testid=vehicle-stop-strip]') as HTMLElement;
    expect(strip.className).not.toContain('overflow-y-auto');
    expect(strip.style.height).toBe('');
    expect(rows(container)[0].className).toContain('text-sm');
    expect(rows(container).map(li => li.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('C'), expect.stringContaining('F')]));
    expect(rows(container)).toHaveLength(4);
    expect(screen.queryByText('A')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 6 stops' }));
    expect(rows(container)).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer stops' }));
    expect(rows(container)).toHaveLength(4);
  });
  it('CIV-6092: a stop with a map match is a button opening it, one with none stays plain text', () => {
    const onStopClick = vi.fn();
    const { container } = render(<LiveStopStrip stops={[{ ...left('A'), stopId: 'a' }, left('B'), next('C')]} colour={colour} stopTarget={st => (st.stopId ? `ttc::${st.stopId}` : null)} onStopClick={onStopClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(onStopClick).toHaveBeenCalledWith('ttc::a');
    expect(screen.queryAllByRole('button')).toHaveLength(1);
    expect(rows(container)[1].querySelector('button')).toBeNull();
    expect(rows(container)[1].textContent).toContain('B');
  });
});

describe('LiveVehicleCard stop buttons (CIV-6092)', () => {
  it('the next stop on a loop opens the visit after the last left stop, not a name match', () => {
    const onStopClick = vi.fn();
    const vehicle = { id: '4500', lat: 43.63, lon: -79.42, vehicleLabel: '4500', headsign: 'Exhibition Loop', directionId: 0, speedKmh: null, delayMin: null, statusLabel: null, status: 'on_time', nextStop: 'Exhibition Loop', atStop: false, tsEpoch: 1000 } as unknown as LiveVehicle;
    const analysis = { patterns: {}, stopNames: [], stopPatterns: { '0': [{ stops: [
      { stopId: 'loop-a', name: 'Exhibition Loop' },
      { stopId: 'mid', name: 'Princes Gates' },
      { stopId: 'loop-b', name: 'Exhibition Loop' },
      { stopId: 'end', name: 'Queens Quay' },
    ] }] } } as unknown as RouteAnalysisPatterns;
    render(<LiveVehicleCard
      selectedGroup={{ agencySlug: 'ttc', routeShortName: '511' }}
      cardVehicle={vehicle}
      routeCardTitle="511 Exhibition Loop"
      reportAgencyName="TTC" hasAgencies selectedAgencyName="TTC" allListed={[vehicle]}
      selectedRouteModeWord="Streetcar" selectedRouteModeLabel={null}
      cardDirectionLabel="Exhibition Loop"
      cardAnalysis={analysis}
      cardAnalysisSettled cardDirectionsReady cardNowSec={1020}
      measuredLateness={{ stopName: 'Princes Gates', stopId: 'mid', delaySec: 0, status: 'on_time', stops: [
        { stopId: 'loop-a', name: 'Exhibition Loop', delaySec: 0, status: 'on_time' },
        { stopId: 'mid', name: 'Princes Gates', delaySec: 0, status: 'on_time' },
      ] }}
      colorMode="default" onBack={() => {}} onStopClick={onStopClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next stop: Exhibition Loop' }));
    expect(onStopClick).toHaveBeenCalledWith('ttc::loop-b', 0);
    fireEvent.click(screen.getByRole('button', { name: 'Exhibition Loop' }));
    expect(onStopClick).toHaveBeenCalledWith('ttc::loop-a', 0);
  });
  it('a stop the analysis lacks opens by the map\'s own lines, and an id with another name never does', () => {
    const onStopClick = vi.fn();
    const vehicle = { id: '3236', lat: 43.63, lon: -79.43, vehicleLabel: '3236', headsign: 'Broadview', directionId: 1, speedKmh: null, delayMin: null, statusLabel: null, status: 'on_time', nextStop: 'King St West at Shaw St', atStop: false, tsEpoch: 1000 } as unknown as LiveVehicle;
    const names: Record<string, string> = { '4194': 'King St West at Wilson Park Rd', '4166': 'King St West at Dufferin St', '4167': 'King St West at Dufferin St', '4162': 'King St West at Shaw St', '4163': 'King St West at Shaw St', '5735': 'Midland Ave at Prudential Dr' };
    const line = (directionId: number, stopOrder: string[]) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [] }, properties: { routeShortName: '504', directionId, stopOrder } });
    render(<LiveVehicleCard
      selectedGroup={{ agencySlug: 'ttc', routeShortName: '504' }}
      cardVehicle={vehicle}
      routeCardTitle="504 King"
      reportAgencyName="TTC" hasAgencies selectedAgencyName="TTC" allListed={[vehicle]}
      selectedRouteModeWord="Streetcar" selectedRouteModeLabel={null}
      cardDirectionLabel="Broadview"
      cardAnalysis={{ patterns: {}, stopNames: [], stopPatterns: { '1': [{ stops: [{ stopId: '8135', name: 'Queen St West at Dufferin St' }] }] } } as unknown as RouteAnalysisPatterns}
      cardAnalysisSettled cardDirectionsReady cardNowSec={1020}
      measuredLateness={{ stopName: 'King St West at Dufferin St', stopId: '8135', delaySec: 0, status: 'on_time', stops: [
        { stopId: '1', name: 'King St West at Nowhere Ave', delaySec: 0, status: 'on_time' },
        { stopId: '5735', name: 'King St West at Wilson Park Rd', delaySec: 0, status: 'on_time' },
        { stopId: '8135', name: 'King St West at Dufferin St', delaySec: 0, status: 'on_time' },
      ] }}
      mapStops={{ type: 'FeatureCollection', features: [
        line(0, ['4163', '4167']), line(1, ['4194', '4166', '4162']),
        ...Object.entries(names).map(([stopId, stopName]) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-79.4, 43.6] }, properties: { stopId, stopName } })),
      ] }}
      colorMode="default" onBack={() => {}} onStopClick={onStopClick} />);
    for (const [name, id] of [['King St West at Wilson Park Rd', '4194'], ['King St West at Dufferin St', '4166'], ['Next stop: King St West at Shaw St', '4162']]) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(onStopClick).toHaveBeenLastCalledWith(`ttc::${id}`, 1);
    }
    expect(screen.queryByRole('button', { name: 'King St West at Nowhere Ave' })).toBeNull();
  });
  it('reads the analysis in the map\'s direction numbers, so the stop across the street never opens; Studio keeps to the analysis', () => {
    const at = (stopId: string, name: string) => ({ stopId, name });
    const east = [{ stops: [at('e1', 'Yonge St'), at('e2', 'Church St'), at('e3', 'Jarvis St')] }];
    const west = [{ stops: [at('w3', 'Jarvis St'), at('w2', 'Church St'), at('w1', 'Yonge St')] }];
    // The map's 0 is east, the analysis's 0 is west (the TTC's 504).
    const byDir = stopPatternsByMapDirection({ '0': west, '1': east }, { '0': [{ stops: [at('e1', 'Yonge St'), at('e2', 'Church St'), at('e9', 'Parliament St')] }], '1': west });
    expect(byDir['0'].flatMap(p => p.stops.map(s => s.stopId))).toEqual(['e1', 'e2', 'e9', 'e1', 'e2', 'e3']);
    expect(new Set(byDir['1'].flatMap(p => p.stops.map(s => s.stopId)))).toEqual(new Set(['w1', 'w2', 'w3']));
    expect(stopPatternsByMapDirection({ '0': west }, {})).toEqual({ '0': west });
    expect(stopPatternsByMapDirection({ '0': west }, { '0': east, '1': east })['0']).toEqual(east);
    const vehicle = { id: '1', lat: 43.6, lon: -79.4, vehicleLabel: '1', headsign: 'Broadview', directionId: 0, speedKmh: null, delayMin: null, statusLabel: null, status: 'on_time', nextStop: 'Parliament St', atStop: false, tsEpoch: 1000 } as unknown as LiveVehicle;
    const features = [
      ...[[0, ['e1', 'e2', 'e9']], [1, ['w3', 'w2', 'w1']]].map(([directionId, stopOrder]) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [] }, properties: { routeShortName: '504', directionId, stopOrder } })),
      ...Object.entries({ e1: 'Yonge St', e2: 'Church St', e9: 'Parliament St', w1: 'Yonge St', w2: 'Church St', w3: 'Jarvis St' }).map(([stopId, stopName]) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-79.4, 43.6] }, properties: { stopId, stopName } })),
    ];
    const onStopClick = vi.fn();
    const card = (analysisStopsOnly: boolean) => (<LiveVehicleCard
      selectedGroup={{ agencySlug: 'ttc', routeShortName: '504' }} cardVehicle={vehicle} routeCardTitle="504 King"
      reportAgencyName="TTC" hasAgencies selectedAgencyName="TTC" allListed={[vehicle]} selectedRouteModeWord="Streetcar" selectedRouteModeLabel={null} cardDirectionLabel="Broadview"
      cardAnalysis={{ patterns: {}, stopNames: [], stopPatterns: { '0': west, '1': east } } as unknown as RouteAnalysisPatterns}
      cardAnalysisSettled cardDirectionsReady cardNowSec={1020}
      measuredLateness={{ stopName: 'Church St', stopId: '77', delaySec: 0, status: 'on_time', stops: [{ stopId: '77', name: 'Church St', delaySec: 0, status: 'on_time' }] }}
      mapStops={{ type: 'FeatureCollection', features }} analysisStopsOnly={analysisStopsOnly} colorMode="default" onBack={() => {}} onStopClick={onStopClick} />);
    const { rerender } = render(card(false));
    fireEvent.click(screen.getByRole('button', { name: 'Church St' }));
    expect(onStopClick).toHaveBeenLastCalledWith('ttc::e2', 0);
    fireEvent.click(screen.getByRole('button', { name: 'Next stop: Parliament St' }));
    expect(onStopClick).toHaveBeenLastCalledWith('ttc::e9', 0);
    rerender(card(true));
    expect(screen.getByRole('button', { name: 'Church St' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next stop: Parliament St' })).toBeNull();
  });
});
