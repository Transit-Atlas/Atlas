// CIV-6048 (Ryan, Studio Live for the TTC: the Light rail pill said 2, and picking it gave "No light rail routes match."): on Live the
// card's mode pills count the routes in the list under them, never the schedule's.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Agency } from '../../../App';
import { LIVE_MODE_NO_LIVE_DATA, LIVE_MODE_NO_VEHICLES_IN_VIEW } from '../../../../shared/noticeCopy';
import { AgencyCard } from '../AgencyCard';

const agency = { slug: 'ttc', name: 'TTC', region: 'Ontario', center: [43, -79], url: '' } as unknown as Agency;
const route = (routeShortName: string, routeType: number) => ({ type: 'Feature', geometry: null, properties: { routeId: routeShortName, routeShortName, routeLongName: routeShortName, routeType, day: 'Weekday' } });
const layers = { ttc: { type: 'FeatureCollection', features: [route('5', 0), route('504', 0), route('7', 3), route('1', 1)] } } as never;
const card = (listed: string[]) => (
  <AgencyCard agency={agency} layers={layers} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()} hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}}
    live={{ figures: null, listed: new Set(listed), routes: only => <p data-testid="list">{listed.filter(r => !only || only.has(r)).join(',')}</p> }} />
);
const pills = () => screen.getAllByRole('button').filter(b => /\d$/.test(b.textContent ?? ''));

it('each pill counts the rows it leaves, and a mode with none in view is greyed in its place (CIV-6094)', () => {
  const { rerender } = render(card(['504', '7', '1']));
  const before = pills();
  expect(before.length).toBeGreaterThan(0);
  for (const pill of before) {
    fireEvent.click(pill);
    expect(screen.getByTestId('list').textContent!.split(',')).toHaveLength(Number(pill.textContent!.match(/\d+$/)![0]));
    fireEvent.click(pill);
  }
  // The picked mode's last vehicle goes in: its pill greys in place, and the list is whole again.
  fireEvent.click(pills()[0]);
  rerender(card(['7']));
  expect(screen.getByTestId('list').textContent).toBe('7');
});

it('a mode picked then left with none in view stays unpicked when one comes back (CIV-6094)', () => {
  const { rerender } = render(card(['504', '7', '1']));
  fireEvent.click(pills()[0]);
  expect(screen.getByTestId('list').textContent!.split(',')).toHaveLength(1);
  rerender(card(['7']));
  expect(screen.getByTestId('list').textContent).toBe('7');
  // A vehicle of the picked mode comes back: the pick does not silently return.
  rerender(card(['504', '7', '1']));
  expect(screen.getByTestId('list').textContent).toBe('504,7,1');
});

it('a greyed pill has no number, cannot be picked, and says why: not followed, or followed with none in view', () => {
  const { rerender } = render(card(['504', '7', '1']));
  const labels = () => screen.getAllByRole('button').map(b => (b.textContent ?? '').replace(/\s*\d+$/, '').replace(/,.*$/, ''));
  const order = labels();
  rerender(card(['7']));
  expect(labels()).toEqual(order);
  const greyed = screen.getAllByRole('button').filter(b => b.getAttribute('aria-disabled') === 'true');
  expect(greyed).toHaveLength(3);
  for (const pill of greyed) expect(pill.textContent).not.toMatch(/\d/);
  // CIV-6088: Live follows every alphanumeric TTC route, so 504, 1 and 5 are all followed with none in view now.
  // The reason says in view, never out now: the list is in-view only, so a vehicle may be out off-screen.
  const inView = screen.getAllByRole('button', { name: new RegExp(LIVE_MODE_NO_VEHICLES_IN_VIEW) });
  expect(inView).toHaveLength(3);
  for (const pill of inView) expect(pill).toHaveAttribute('title', LIVE_MODE_NO_VEHICLES_IN_VIEW);
  expect(LIVE_MODE_NO_VEHICLES_IN_VIEW).toMatch(/in view/);
  for (const pill of greyed) fireEvent.click(pill);
  expect(screen.getByTestId('list').textContent).toBe('7');
  // A vehicle comes back: the pill is live again, counting the rows it leaves.
  rerender(card(['504', '7', '1']));
  for (const pill of pills()) {
    fireEvent.click(pill);
    expect(screen.getByTestId('list').textContent!.split(',')).toHaveLength(Number(pill.textContent!.match(/\d+$/)![0]));
    fireEvent.click(pill);
  }
});

it('a mode with no service today keeps its greyed pill, in its place (CIV-6094)', () => {
  // The ferry runs on Saturdays only, so today's (Weekday) routes have no ferry at all.
  const ferry = { type: 'Feature', geometry: null, properties: { routeId: '999', routeShortName: '999', routeLongName: '999', routeType: 4, day: 'Saturday' } };
  const layersWithFerry = { ttc: { type: 'FeatureCollection', features: [...(layers as never as { ttc: { features: unknown[] } }).ttc.features, ferry] } } as never;
  render(
    <AgencyCard agency={agency} layers={layersWithFerry} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()} hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}}
      live={{ figures: null, listed: new Set(['7']), routes: only => <p data-testid="list">{['7'].filter(r => !only || only.has(r)).join(',')}</p> }} />
  );
  // CIV-6088: 999 is alphanumeric, so Live follows the TTC ferry too, with none in view now.
  const ferryPill = screen.getByRole('button', { name: /Ferry/ });
  expect(ferryPill).toHaveAttribute('aria-disabled', 'true');
  expect(ferryPill).toHaveAttribute('title', LIVE_MODE_NO_VEHICLES_IN_VIEW);
  expect(ferryPill.textContent).not.toMatch(/\d/);
  fireEvent.click(ferryPill);
  expect(screen.getByTestId('list').textContent).toBe('7');
});

it('a mode Live does not follow at all says no live data (CIV-6094)', () => {
  // CIV-6088 keeps no-data coverage off the TTC (followed whole since then): an agency Live does not follow here.
  const uncovered = { slug: 'uncovered', name: 'Uncovered', region: 'Ontario', center: [43, -79], url: '' } as unknown as Agency;
  const uncoveredLayers = { uncovered: { type: 'FeatureCollection', features: [route('7', 3), route('504', 0)] } } as never;
  render(
    <AgencyCard agency={uncovered} layers={uncoveredLayers} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()} hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}}
      live={{ figures: null, listed: new Set(['7']), routes: only => <p data-testid="list">{['7'].filter(r => !only || only.has(r)).join(',')}</p> }} />
  );
  const greyed = screen.getAllByRole('button').filter(b => b.getAttribute('aria-disabled') === 'true');
  expect(greyed).toHaveLength(1);
  expect(greyed[0]).toHaveAttribute('title', LIVE_MODE_NO_LIVE_DATA);
  expect(screen.queryByRole('button', { name: new RegExp(LIVE_MODE_NO_VEHICLES_IN_VIEW) })).toBeNull();
});
