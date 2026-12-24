// CIV-5720: once a stop card lists every trip at a stop no row lists, Columbia Area Transit 3643 at stop 2454789 (weekday
// midday) has two rows to the same destination: direction 1, 4 trips every 90, and direction 0, the one 12:50 trip. Sorted by
// direction id alone, the card led with "1 trip" and put the real figure second. A card never leads with a row that has no
// figure while another direction has one.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import StopRouteGroup from '../panels/StopRouteGroup';
import { routeLabels } from '../../../../shared/format';

const branch = (directionId: number, value: number | null, tripsText?: string) => ({
  rKey: 'columbia-area-transit::3643',
  headsign: 'CAT Transit Center',
  directionId,
  service: { value, provenance: value == null ? 'none' : 'stop', ...(value == null ? {} : { byPeriod: { midday: value } }) },
  rowHeadway: value,
  ...(tripsText ? { tripsText } : {}),
});

const renderRows = (branches: ReturnType<typeof branch>[]) => {
  const { container } = render(
    <StopRouteGroup shortName="3643" label={routeLabels({ shortName: '3643', longName: '' })} longName="" branches={branches as never} period="midday" onOpenRoute={() => {}} />,
  );
  return container.textContent ?? '';
};

describe('a stop card leads with a row that has a figure (CIV-5720)', () => {
  it('Columbia 3643: the every-90 direction comes before the one-trip direction, whatever their direction ids', () => {
    const text = renderRows([branch(0, null, '1 trip, 12–1 PM'), branch(1, 90)]);
    expect(text).toMatch(/90/);
    expect(text).toMatch(/1 trip/);
    expect(text.indexOf('90')).toBeLessThan(text.indexOf('1 trip'));
  });

  it('with a figure in both directions, direction id order stands', () => {
    const text = renderRows([branch(1, 20), branch(0, 45)]);
    expect(text.indexOf('45')).toBeLessThan(text.indexOf('20'));
  });

  // CIV-6931: words that only add a time ("every 45 min from 4:31 PM") change neither the row's place nor its colour.
  it('a row that gains its own time keeps its place and its colour', () => {
    const rows = (add: object) => render(
      <StopRouteGroup shortName="3643" label={routeLabels({ shortName: '3643', longName: '' })} longName="" period="midday" onOpenRoute={() => {}}
        branches={[{ ...branch(0, 45), ...add }, branch(1, 20)] as never} />,
    ).container;
    const colours = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('.rounded-full')].map(d => d.style.background);
    const before = rows({});
    const after = rows({ periodText: 'every 45 min from 10:31 AM', wordsAddTime: true });
    expect(after.textContent).toMatch(/from 10:31\sAM/);
    expect(after.textContent!.indexOf('45')).toBeLessThan(after.textContent!.indexOf('20'));
    expect(colours(before)).toHaveLength(2);
    expect(colours(after)).toEqual(colours(before));
  });
});
