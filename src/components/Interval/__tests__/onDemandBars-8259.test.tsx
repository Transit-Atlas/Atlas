// CIV-8259 (Strategy, January 2, 2027): "The bars give trips on booked routes", and a route with a made-up timetable draws none.
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ShapeProperties } from '../../../hooks/useIntervalStats';
import { RouteCardHeadway } from '../panels/RouteCardHeadway';

const row = (over: object) => ({
  routeId: 'A400', routeShortName: 'A400', routeType: 3, day: 'Weekday', serviceClass: 'irregular', tier: 'span', headway: null, directionId: 0, headsign: 'Secteur St-Joachim',
  stretchRole: 'main', stretchIndex: 0, departuresByHour: { 7: 2, 8: 2, 9: 1 }, departuresInDay: 5, ...over,
}) as unknown as ShapeProperties;
const greys = (d: ShapeProperties, shown: ShapeProperties[] = [d]) => render(<RouteCardHeadway
  currentRoute={{ routeShortName: 'A400', routeLongName: null, directions: [d] }} routeSlug="drummondville" routeAgency={undefined} setSelectedAgencySlug={undefined} setSelectedRoute={() => {}}
  maxHeadway={Infinity} period="amPeak" setPeriod={() => {}} directionGroups={[{ dirId: 0, realTier: [], span: shown }]} hideSpan={false} routeIsStale={false}
  selectedRouteOutOfFilter={false} expDateStr="" hoveredBranch={null} setHoveredBranch={() => {}} />).queryAllByTestId('sparkline-trips-only').map(e => e.getAttribute('aria-label'));

it('draws a booked route\'s trips', () => expect(greys(row({ onDemand: true, bookingRequired: true, hadHourWaits: true }))).toEqual(['2 trips', '2 trips', '1 trip']));
it('draws nothing where there are no trips to give', () => expect(greys(row({ onDemand: true, departuresByHour: undefined }))).toEqual([]));
it('adds no chart to an ordinary route without a wait', () => expect(greys(row({}))).toEqual([]));
it('adds no chart to a booked route whose card had none (Eastern Sierra\'s Benton-Bishop, one trip a day)', () => expect(greys(row({ onDemand: true, bookingRequired: true }))).toEqual([]));
it('keeps the day\'s chart on a card for a part of the day it doesn\'t run, as it had with waits (A400, weekday late)', () => expect(greys(row({ onDemand: true, bookingRequired: true, hadHourWaits: true }), [])).toEqual(['2 trips', '2 trips', '1 trip']));
