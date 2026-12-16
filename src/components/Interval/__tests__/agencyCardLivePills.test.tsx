// CIV-6048 (Ryan, Studio Live for the TTC: the Light rail pill said 2, and picking it gave "No light rail routes match."): on Live the
// card's mode pills count the routes in the list under them, never the schedule's.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Agency } from '../../../App';
import { AgencyCard } from '../AgencyCard';

const agency = { slug: 'ttc', name: 'TTC', region: 'Ontario', center: [43, -79], url: '' } as unknown as Agency;
const route = (routeShortName: string, routeType: number) => ({ type: 'Feature', geometry: null, properties: { routeId: routeShortName, routeShortName, routeLongName: routeShortName, routeType, day: 'Weekday' } });
const layers = { ttc: { type: 'FeatureCollection', features: [route('5', 0), route('504', 0), route('7', 3), route('1', 1)] } } as never;
const card = (listed: string[]) => (
  <AgencyCard agency={agency} layers={layers} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()} hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}}
    live={{ figures: null, listed: new Set(listed), routes: only => <p data-testid="list">{listed.filter(r => !only || only.has(r)).join(',')}</p> }} />
);
const pills = () => screen.getAllByRole('button').filter(b => /\d$/.test(b.textContent ?? ''));

it('each pill counts the rows it leaves, and a mode with none out has no pill', () => {
  const { rerender } = render(card(['504', '7', '1']));
  const before = pills();
  expect(before.length).toBeGreaterThan(0);
  for (const pill of before) {
    fireEvent.click(pill);
    expect(screen.getByTestId('list').textContent!.split(',')).toHaveLength(Number(pill.textContent!.match(/\d+$/)![0]));
    fireEvent.click(pill);
  }
  // The picked mode's last vehicle goes in: its pill goes, and the list is whole again.
  fireEvent.click(pills()[0]);
  rerender(card(['7']));
  expect(screen.getByTestId('list').textContent).toBe('7');
});
