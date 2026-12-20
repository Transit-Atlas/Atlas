// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import StopRouteGroup from '../panels/StopRouteGroup';
import type { StopBranch } from '../panels/StopCard';
import { routeLabels } from '../../../../shared/format';
import { ESTIMATED_TIME_HINT } from '../../../../shared/noticeCopy';

// CIV-6221: where all of a stop's times were worked out by Atlas, every clock time on the stop's route rows reads "about 8:04 PM"
// with the shared explanation; a stop with no estimates (or only some) is unchanged.
afterEach(cleanup);
const branch = (headsign: string, directionId: number, periodText: string): StopBranch => ({
  rKey: 'x::29', headsign, directionId, periodText,
  service: { byPeriod: { midday: 29 } } as unknown as StopBranch['service'],
  rowHeadway: 29,
});
const renderGroup = (estimatedTimes?: boolean, branches?: StopBranch[]) => render(
  <StopRouteGroup
    shortName="29" label={routeLabels({ shortName: '29', longName: 'Dufferin' })} longName="Dufferin"
    branches={branches ?? [branch('Exhibition', 0, 'every 29 min until 8:04 PM'), branch('Wilson', 1, 'from 6:12 AM')]}
    period="midday" onOpenRoute={() => {}} {...(estimatedTimes === undefined ? {} : { estimatedTimes })}
  />,
);
const text = () => (document.body.textContent ?? '').replace(/\u00a0/g, ' ');

describe('stop card times Atlas worked out (CIV-6221)', () => {
  it('marks every clock time with "about" and a dotted explanation', () => {
    renderGroup(true);
    expect(text()).toContain('every 29 min until about 8:04 PM');
    expect(text()).toContain('from about 6:12 AM');
    const hints = screen.getAllByRole('button', { name: /^about \d/ });
    expect(hints.map(h => h.textContent?.replace(/\u00a0/g, ' '))).toEqual(['about 8:04 PM', 'about 6:12 AM']);
    fireEvent.focus(hints[0]);
    expect(screen.getByRole('tooltip').textContent).toBe(ESTIMATED_TIME_HINT);
  });
  it('leaves the words alone when the stop has no estimated times, or the card says nothing about it', () => {
    for (const flag of [false, undefined]) {
      renderGroup(flag);
      expect(text()).toContain('every 29 min until 8:04 PM');
      expect(text()).not.toContain('about');
      expect(screen.queryAllByRole('button', { name: /about/ })).toHaveLength(0);
      cleanup();
    }
  });
});

describe('a stop with some estimated times (CIV-6221)', () => {
  it('marks only the time the row names as worked out; the timed row reads as before', () => {
    renderGroup(false, [
      { ...branch('Exhibition', 0, 'every 29 min until 8:04 PM'), estimatedMinutes: [20 * 60 + 4] },
      branch('Wilson', 1, 'from 6:12 AM'),
    ]);
    expect(text()).toContain('every 29 min until about 8:04 PM');
    expect(text()).toContain('from 6:12 AM');
    expect(text()).not.toContain('about 6:12');
    expect(screen.getAllByRole('button', { name: /^about \d/ }).map(h => h.textContent?.replace(/\u00a0/g, ' '))).toEqual(['about 8:04 PM']);
  });
  it('names one time of a row and leaves its other time alone', () => {
    renderGroup(false, [{ ...branch('Exhibition', 0, 'every 29 min from 6:12 AM until 8:04 PM'), estimatedMinutes: [6 * 60 + 12] }]);
    expect(text()).toContain('from about 6:12 AM until 8:04 PM');
  });
  it('a row that names none reads as before, but marks every time where all the stop\'s are estimated', () => {
    renderGroup(true, [{ ...branch('Wilson', 1, 'from 6:12 AM') }]);
    expect(text()).toContain('from about 6:12 AM');
  });
});
