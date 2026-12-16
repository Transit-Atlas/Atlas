// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchRoutesFile } from '../../../shared/searchIndex';

const loadSearchRoutes = vi.hoisted(() => vi.fn());
vi.mock('../../lib/searchIndex', () => ({ loadSearchRoutes, loadSearchStops: async () => null }));
import { useIndexSearch } from '../useIndexSearch';

const file: SearchRoutesFile = { v: 1, agencies: ['ttc'], routes: [[0, '1', '504', 'King', 0, 43.6, -79.4], [0, '2', '501', 'Queen', 0, 43.6, -79.4]] };
const names = new Map([['ttc', 'TTC']]);
const search = () => renderHook(({ q }: { q: string }) => useIndexSearch(q, null, names), { initialProps: { q: '' } });

describe('useIndexSearch (CIV-6264)', () => {
  beforeEach(() => { loadSearchRoutes.mockReset().mockResolvedValue(file); });

  it('loads from the second letter, and nothing more as the search is typed on', async () => {
    const { result, rerender } = search();
    rerender({ q: '5' });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(loadSearchRoutes).not.toHaveBeenCalled();
    rerender({ q: '50' });
    await waitFor(() => expect(result.current.routes).toHaveLength(2));
    rerender({ q: '504' });
    expect(result.current.routes.map(r => r.routeShortName)).toEqual(['504']);
    expect(loadSearchRoutes).toHaveBeenCalledTimes(1);
  });

  it('keeps listing routes when deleted back to one letter', async () => {
    const { result, rerender } = search();
    rerender({ q: '50' });
    await waitFor(() => expect(result.current.routes).toHaveLength(2));
    rerender({ q: '5' });
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.routes).toHaveLength(2));
    expect(loadSearchRoutes).toHaveBeenLastCalledWith('5');
  });

  it('ignores an earlier search that answers after a later one', async () => {
    let answerFirst: (f: SearchRoutesFile) => void = () => {};
    loadSearchRoutes.mockImplementation((q: string) => (q === 'qu' ? new Promise(resolve => { answerFirst = resolve; }) : Promise.resolve({ ...file, routes: [file.routes[0]] })));
    const { result, rerender } = search();
    rerender({ q: 'qu' });
    rerender({ q: 'ki' });
    await waitFor(() => expect(result.current.routes).toHaveLength(1));
    answerFirst({ ...file, routes: [file.routes[1]] });
    await Promise.resolve();
    expect(result.current.routes.map(r => r.routeShortName)).toEqual(['504']);
  });
});
