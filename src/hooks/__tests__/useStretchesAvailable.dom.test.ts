import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// CIV-1092: the "Combine shared stretches" switch shows only where an agency in view has a published stretches file.
const files = vi.hoisted(() => ({ byAgency: {} as Record<string, unknown[]>, asked: [] as string[] }));
vi.mock('../../lib/agencyGeo', () => ({
  fetchAgencyStretches: vi.fn(async (agency: { slug: string }) => { files.asked.push(agency.slug); return files.byAgency[agency.slug] ?? []; }),
}));

import { useStretchesAvailable } from '../useStretchesAvailable';

const agency = (slug: string) => ({ slug }) as never;
const line = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: {} };

describe('useStretchesAvailable', () => {
  it('no file (or the empty collection) means no switch', async () => {
    files.byAgency = { none: [] };
    const { result } = renderHook(() => useStretchesAvailable([agency('none')], 'none', true));
    await waitFor(() => expect(files.asked).toContain('none'));
    expect(result.current).toBe(false);
  });

  it('a file with lines shows the switch, and it is still off by default (the switch state lives in Interval)', async () => {
    files.byAgency = { has: [line] };
    const { result } = renderHook(() => useStretchesAvailable([agency('has')], 'has', true));
    await waitFor(() => expect(result.current).toBe(true));
    const src = readFileSync(resolve(__dirname, '../../apps/Interval.tsx'), 'utf8');
    expect(src).toContain("useState(() => FEATURES.corridors && !!readUrlParam(searchParams, LINK_SWITCHES.corridors))");
    expect(src).toContain('FEATURES.corridors && stretchesAvailable && !nightServiceView');
  });

  it('asks each agency once, not again when the view changes', async () => {
    files.byAgency = { a: [line] }; files.asked = [];
    const { result, rerender } = renderHook(({ key }) => useStretchesAvailable([agency('a'), agency('b')], key, true), { initialProps: { key: 'a' } });
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ key: 'a|b' }); rerender({ key: 'a' }); rerender({ key: 'a|b' });
    await waitFor(() => expect(files.asked.filter(s => s === 'b')).toHaveLength(1));
    expect(files.asked.filter(s => s === 'a')).toHaveLength(1);
  });

  it('is off, and asks nothing, while the flag is off', () => {
    files.asked = [];
    const { result } = renderHook(() => useStretchesAvailable([agency('has')], 'has', false));
    expect(result.current).toBe(false);
    expect(files.asked).toEqual([]);
  });

  // CIV-6384: the list changing while a file loads (agencies still arriving, a pan, ?quality=1's filtered list) kept the
  // switch hidden all visit: the answer was dropped and the agency, already asked, was never asked again.
  it('keeps an answer that arrives after the list changed', async () => {
    let release!: () => void;
    const { fetchAgencyStretches } = await import('../../lib/agencyGeo');
    vi.mocked(fetchAgencyStretches).mockImplementationOnce(async () => { await new Promise<void>(r => { release = r; }); return [line] as never; });
    const { result, rerender } = renderHook(({ list }) => useStretchesAvailable(list, 'late', true), { initialProps: { list: [agency('late')] } });
    rerender({ list: [agency('late'), agency('other')] });
    release();
    await waitFor(() => expect(result.current).toBe(true));
  });
});
