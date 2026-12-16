// CIV-6127: "Biggest changes first" goes by the change up to the slider's year, never one still to come; the header keeps
// saying what History covers in full.
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { HistoryView } from '../../../../shared/historyYearMap';
import { HistoryAgencyPanel } from '../HistoryAgencyPanel';
import type { AgencyHistory, RouteSnapshot } from '../types';

const snap = (year: number, midday: number): RouteSnapshot => ({
  label: `Sep ${year}`, year, weekdayHeadwayMin: midday, headwayByPeriod: { midday },
  v2: { refDate: `${year}0901`, key: `${year}0901`, rep: { h: midday, p: { midday } } },
} as unknown as RouteSnapshot);
const route = (name: string, ...snapshots: RouteSnapshot[]) => ({ routeShortName: name, routeName: name, currentRouteType: 3, snapshots });
const agency = {
  slug: 'test', name: 'Test Transit', region: '',
  // Alder's big change comes in 2024; Birch's smaller one came in 2015.
  routes: [route('Alder', snap(2010, 10), snap(2015, 10), snap(2024, 60)), route('Birch', snap(2010, 10), snap(2015, 20), snap(2024, 20))],
} as unknown as AgencyHistory;
const view = { day: 'Weekday', period: 'midday', maxHeadway: null } as unknown as HistoryView;

const textAt = (year: number) => render(
  <MemoryRouter>
    <HistoryAgencyPanel agencyHistory={agency} nameParts={{ primary: 'Test Transit' }} selectedYear={year} view={view} routeQuery="" activeFilter={null}
      setActiveFilter={() => {}} onRouteSelect={() => {}} onBack={() => {}} frameClassName="" frameStyle={{}} />
  </MemoryRouter>,
).container.textContent ?? '';

describe("History's agency list at the slider's year (CIV-6127)", () => {
  it('puts the route that had changed by that year first', () => {
    const in2015 = textAt(2015), in2024 = textAt(2024);
    expect(in2015.indexOf('Birch')).toBeGreaterThan(-1);
    expect(in2015.indexOf('Birch')).toBeLessThan(in2015.indexOf('Alder'));
    expect(in2024.indexOf('Alder')).toBeLessThan(in2024.indexOf('Birch'));
  });

  it('keeps the routes and years History covers in the header at every year', () => {
    for (const year of [2010, 2015, 2024]) expect(textAt(year)).toContain('2 routes · 2010–2024');
  });
});
