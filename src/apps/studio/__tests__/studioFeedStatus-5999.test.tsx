// CIV-5999 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's Live says when its feed is late or down, with
// main Live's own status, button and list, never a copy.
import { render, renderHook, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const now = Math.floor(Date.now() / 1000);
const AGENCIES = [{ slug: 'yrt', name: 'York Region Transit' }];
const polled = { vehiclesBySlug: {} as Record<string, unknown[]>, errorBySlug: {} as Record<string, string>, degradedBySlug: {}, nextPollAt: 99 };
const shared = { retryAt: null, setRetryAt: vi.fn(), feeds: null, setFeeds: vi.fn(), listOpen: false, setListOpen: vi.fn() };
vi.mock('../../../hooks/useLiveFeeds', () => ({ useLiveFeeds: () => polled }));
vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => undefined }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: AGENCIES }) }));
vi.mock('../../../context/MapRoutes', () => ({ useMapRoutesFor: () => null, onMapRoutes: (x: unknown) => x }));
vi.mock('../../../context/LiveVehiclesMapOverlay', async orig => ({ ...(await orig<object>()), useLiveVehiclesMapOverlay: () => ({ overlay: null, setOverlay: () => {} }), useLiveFeedsDown: () => shared }));

import StudioLivePanel from '../StudioLivePanel';
import { useStudioLiveVehicles } from '../useStudioLiveVehicles';

const ROWS: [] = [];
const page = () => renderHook(() => useStudioLiveVehicles('yrt', null, () => {}, ROWS)).result.current;
beforeEach(() => { polled.vehiclesBySlug = {}; polled.errorBySlug = {}; shared.setFeeds.mockClear(); shared.setRetryAt.mockClear(); });

describe("Studio's Live hands the map its feed's status (CIV-5999)", () => {
  it("the agency's newest report, by name", () => {
    polled.vehiclesBySlug = { yrt: [{ id: 'a', routeShortName: '1', agencySlug: 'yrt', lat: 43.8, lon: -79.4, tsEpoch: now - 480 }] };
    page();
    expect(shared.setFeeds).toHaveBeenCalledWith([{ slug: 'yrt', name: 'York Region Transit', newestSec: now - 480, failed: false }]);
    expect(shared.setRetryAt).toHaveBeenLastCalledWith(null);
  });
  it('a feed that is down, with the next try', () => {
    polled.errorBySlug = { yrt: 'down' };
    page();
    expect(shared.setFeeds).toHaveBeenCalledWith([{ slug: 'yrt', name: 'York Region Transit', newestSec: null, failed: true }]);
    expect(shared.setRetryAt).toHaveBeenCalledWith(99);
  });
  it('nothing before the first answer', () => {
    page();
    expect(shared.setFeeds).toHaveBeenCalledWith([]);
  });
});

describe('the list opens above the panel (CIV-5999)', () => {
  it('and never remounts the panel', () => {
    const live = page();
    const at = (open: boolean) => (
      <StudioLivePanel search={<i />} frameStyle={{}} live={{ ...live, status: { ...live.status, liveListOpen: open, liveStatusFeeds: [{ slug: 'yrt', name: 'York Region Transit', newestSec: now - 480, failed: false }] } }}><p>panel</p></StudioLivePanel>
    );
    const { rerender } = render(at(false));
    const panel = screen.getByText('panel');
    expect(screen.queryByTestId('live-status-panel')).toBeNull();
    rerender(at(true));
    expect(screen.getByTestId('live-status-panel').textContent).toContain('York Region Transit');
    expect(screen.getByTestId('live-status-panel').compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('panel')).toBe(panel);
  });
  it('and never sets the panel\'s width, which would sweep it over the map as the list closes (CIV-6002)', () => {
    const column = readFileSync(join(import.meta.dirname, '../StudioLivePanel.tsx'), 'utf8').match(/const STATUS_COLUMN = `([^`]*)`/)![1];
    expect(column).not.toMatch(/\*:!?(min-|max-)?w-/);
  });
  it("main Live and Studio share the status, the button's list and what closes it", () => {
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    expect(read('live/liveVehicles/useLiveFeedStatus.ts')).toContain('= useStatusFeeds(');
    const studio = read('studio/useStudioLiveVehicles.ts') + read('studio/StudioLivePanel.tsx');
    for (const piece of ['useStatusFeeds(', 'useLiveStatusList(', '<LiveStatusPanel']) expect(studio, piece).toContain(piece);
  });
});
