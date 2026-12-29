import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { RouteCardRows } from '../components/Interval/panels/RouteCardHeadway';
import { SHARED_STRETCH_LABEL } from '../../shared/noticeCopy';

/**
 * CIV-3524 (#2027): YRT Viva Blue southbound has one destination row (to Finch GO) under a "Shared stretch" row. On a live
 * card both read the same vehicles, so Studio Live showed "Shared stretch 7" over "to Finch GO 7". A live card leaves the
 * Shared stretch row out where a direction has one destination; the map's schedule card and a live direction with two
 * destinations keep it.
 */
const row = (headsign: string, headway: number) => ({
  id: headsign,
  dirId: 1,
  feature: { headsign },
  label: `to ${headsign}`,
  hover: null,
  display: () => ({ value: { headway, isLimited: false }, singleLine: true, valueEnd: false }),
});
const model = (rows: ReturnType<typeof row>[]) => ({
  showDirectionSections: true,
  noRegularLabel: '',
  limitedWord: '',
  groups: [{
    dirId: 1,
    boundLabel: 'Southbound',
    shared: { label: SHARED_STRETCH_LABEL, headway: 7, hover: { directionId: 1, headsigns: [], sharedStopIds: [], sharedHeadway: 7, isCore: true } },
    rows,
    spanRows: [],
  }],
}) as never;
const rowLive = () => null;

describe('live card: no Shared stretch row over a direction with one destination (CIV-3524)', () => {
  it('leaves it out on a live card with one destination row', () => {
    render(<RouteCardRows model={model([row('Finch GO Bus Terminal', 7)])} reportRef={createRef()} rowLive={rowLive} />);
    expect(screen.queryByText(SHARED_STRETCH_LABEL)).toBeNull();
    expect(screen.getByText('to Finch GO Bus Terminal')).toBeTruthy();
  });

  it('keeps it on a live card with two destinations', () => {
    render(<RouteCardRows model={model([row('Newmarket Terminal', 16), row('Bernard Terminal', 16)])} reportRef={createRef()} rowLive={rowLive} />);
    expect(screen.getByText(SHARED_STRETCH_LABEL)).toBeTruthy();
  });

  it("keeps it on the map's schedule card (no live rows)", () => {
    render(<RouteCardRows model={model([row('Finch GO Bus Terminal', 7)])} reportRef={createRef()} />);
    expect(screen.getByText(SHARED_STRETCH_LABEL)).toBeTruthy();
  });
});
