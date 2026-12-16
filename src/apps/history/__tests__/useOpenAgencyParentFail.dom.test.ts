// A parent agency whose one feed's history file fails to parse shows the load error whole, never a
// partial agency silently missing that feed's routes (useOpenAgency's promise: error, never partial data).
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loaders = vi.hoisted(() => ({ agency: vi.fn(), shapes: vi.fn() }));
vi.mock('../../../utils/historyV2Loader', () => ({ loadHistoryAgencyV2: loaders.agency, loadHistoryShapesV2: loaders.shapes }));

import { useOpenAgency } from '../useOpenAgency';
import type { AgencyHistory } from '../types';

const agency = (slug: string): AgencyHistory => ({ slug, name: slug, region: '', routes: [{ routeShortName: '1', routeName: 'One', snapshots: [{ label: 'Sep 2020', year: 2020, weekdayHeadwayMin: 10 }] }] });
const okAgency = (slug: string) => Promise.resolve({ ok: true as const, value: { slug, routes: [{ routeShortName: '1', routeName: 'One', snapshots: [{ label: 'Sep 2020', year: 2020, weekdayHeadwayMin: 10 }] }] } });
const fail = { ok: false as const, error: { code: 'bad-field' as const, path: 'routes.0', message: 'cannot read' } };

describe('a parent agency with one unreadable feed (useOpenAgency)', () => {
  beforeEach(() => {
    loaders.shapes.mockResolvedValue(fail);
  });

  it('fails whole, with the error state, when a member feed fails and another succeeds', async () => {
    loaders.agency.mockImplementation((slug: string) => (slug === 'mta-subway' ? Promise.resolve(fail) : okAgency(slug)));
    const historyData = [agency('mta'), agency('mta-bus'), agency('mta-subway')];
    const membersOf = new Map([['mta', ['mta-bus', 'mta-subway']]]);
    const catalogBySlug = new Map([['mta-bus', { parentAgency: 'mta' }], ['mta-subway', { parentAgency: 'mta' }]]);
    const { result } = renderHook(() => useOpenAgency({ selectedSlug: 'mta', historyData, membersOf, catalogBySlug }));
    await waitFor(() => expect(result.current.openAgencyFailed).toBe(true));
    expect(result.current.openAgencyHistory).toBeNull();
  });

  it('still loads a one-feed agency whose file reads fine', async () => {
    loaders.agency.mockImplementation((slug: string) => okAgency(slug));
    const historyData = [agency('mta-bus')];
    const membersOf = new Map<string, string[]>();
    const catalogBySlug = new Map<string, { parentAgency?: string }>();
    const { result } = renderHook(() => useOpenAgency({ selectedSlug: 'mta-bus', historyData, membersOf, catalogBySlug }));
    await waitFor(() => expect(result.current.openAgencyHistory?.slug).toBe('mta-bus'));
    expect(result.current.openAgencyFailed).toBe(false);
  });
});
