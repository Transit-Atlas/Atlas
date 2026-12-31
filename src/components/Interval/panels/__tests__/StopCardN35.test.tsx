// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { StopCard } from '../StopCard';

// CIV-1052 (#1169): a stop whose own routes are all idle in the chosen time says so (N35) instead of
// showing only Nearby routes. MiWay stop 0814 at midday: 314 and 315 serve it but don't run then.
describe('stop card with none of its routes in the chosen time', () => {
  it('shows N35 above Nearby routes', () => {
    const text = render(
      <StopCard
        currentStop={{ stopName: 'Dream Crest Rd At Rick Hansen Secondary School' }}
        setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
        stopAgencies={['MiWay']} stopAgencyFilter={null} setStopAgencyFilter={vi.fn()}
        filteredStopRoutes={[]} stopRoutes={[]}
        period="midday" day="Sunday"
        nearbyConnections={[{ rKey: 'miway::10', routeShortName: '10', label: { text: '10', primary: '10', secondary: 'Bristol' } as never, routeLongName: 'Bristol', agencyName: 'MiWay', headway: 25, nearestStopName: 'Bristol Rd At Lismic Blvd', distanceMeters: 489 }]}
      />,
    ).container.textContent?.replace(/⁠/g, '').replace(/ /g, ' ') ?? '';
    expect(text).toContain('No routes stop here from 9 AM–3 PM.');
    expect(text.indexOf('No routes stop here')).toBeLessThan(text.indexOf('Nearby routes'));
  });

  // CIV-6957 critic: the row was blank (name and distance only), because the word was passed as a number's label (RTC 82, weekday PM peak).
  it('writes "Irregular" on a Nearby routes row with no number', () => {
    const text = render(
      <StopCard
        currentStop={{ stopName: 'des Mûriers' }}
        setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
        stopAgencies={['RTC']} stopAgencyFilter={null} setStopAgencyFilter={vi.fn()}
        filteredStopRoutes={[]} stopRoutes={[]}
        period="pmPeak" day="Weekday"
        nearbyConnections={[{ rKey: 'rtc::82', routeShortName: '82', label: { text: '82', primary: '82', secondary: null } as never, routeLongName: '', agencyName: 'RTC', headway: null, nearestStopName: 'des Mûriers', distanceMeters: 120 }]}
      />,
    ).container.textContent ?? '';
    expect(text).toContain('Irregular');
  });

  it('names the day when the whole day is chosen and no route runs that day', () => {
    const text = render(
      <StopCard
        currentStop={{ stopName: 'Dream Crest Rd At Rick Hansen Secondary School' }}
        setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
        stopAgencies={['MiWay']} stopAgencyFilter={null} setStopAgencyFilter={vi.fn()}
        filteredStopRoutes={[]} stopRoutes={[]} period="all" day="Sunday" nearbyConnections={[]}
      />,
    ).container.textContent ?? '';
    expect(text).toContain('No routes stop here on Sundays.');
  });

  // CIV-6818: Big Blue Bus 7's evening buses all end their trip at Wilshire/Western.
  it('where buses come but pick no one up, it says so', () => {
    const text = render(
      <StopCard
        currentStop={{ stopName: 'Western NB & Wilshire FS' }}
        setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
        stopAgencies={['Big Blue Bus']} stopAgencyFilter={null} setStopAgencyFilter={vi.fn()}
        filteredStopRoutes={[]} stopRoutes={[]} noPickups period="evening" day="Weekday" nearbyConnections={[]}
      />,
    ).container.textContent?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? '';
    expect(text).toContain('No routes pick up riders here from 7–11 PM.');
    expect(text).not.toContain('No routes stop here');
  });

  it('says nothing when the agency pill, not the day, empties the list', () => {
    // The picked agency has no Sunday route here, but another agency does (in stopRoutes, before the pill):
    // the card must not claim no routes stop here on Sundays.
    const sundayRoute = {
      shortName: 'LW', agencyName: 'GO Transit', longName: 'LW', branches: [],
      label: { text: 'LW', primary: 'LW', secondary: null },
      noNumber: { rKey: 'GO Transit::LW', text: 'Runs irregularly in this period' },
    } as never;
    const text = render(
      <StopCard
        currentStop={{ stopName: 'Union Station' }}
        setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
        stopAgencies={['TTC', 'GO Transit']} stopAgencyFilter="TTC" setStopAgencyFilter={vi.fn()}
        filteredStopRoutes={[]} stopRoutes={[sundayRoute]} period="all" day="Sunday" nearbyConnections={[]}
      />,
    ).container.textContent ?? '';
    expect(text).not.toContain('No routes stop here');
  });
});
