// CIV-7384: a mode pill picked on a weekday stayed applied on a day that mode doesn't run, so the card said "No routes loaded
// yet" and "0 routes", with the picked pill gone.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Agency } from '../../../App';
import { NO_ROUTES_LOADED } from '../../../../shared/noticeCopy';
import { AgencyCard } from '../AgencyCard';

const agency = { slug: 'ttc', name: 'TTC', region: 'Ontario', center: [43, -79], url: '' } as unknown as Agency;
const route = (routeShortName: string, routeType: number, day: string) => ({ type: 'Feature', geometry: null, properties: { routeId: routeShortName, routeShortName, routeLongName: `Line ${routeShortName}`, routeType, day } });
const layers = { ttc: { type: 'FeatureCollection', features: [route('1', 1, 'Weekday'), route('7', 3, 'Weekday'), route('7', 3, 'Saturday')] } } as never;
const card = (day: 'Weekday' | 'Saturday') => (
  <AgencyCard agency={agency} layers={layers} day={day} period="midday" maxHeadway={Infinity} selectedModes={new Set()} hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}} />
);

it('shows all routes again where the picked mode has none on the new day', () => {
  const { rerender, container } = render(card('Weekday'));
  fireEvent.click(screen.getByRole('button', { name: /^Subway/ }));
  expect(container.textContent).not.toContain('Line 7');
  rerender(card('Saturday'));
  expect(container.textContent).not.toContain(NO_ROUTES_LOADED);
  expect(container.textContent).toContain('Line 7');
});
