import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../../shared/syncUrlParams', () => ({ syncUrlParams: vi.fn() }));
import { useHistoryYearUrl } from '../useHistoryYearUrl';

// CIV-6393 (#1940): a link's ?year= applied once the agency's years loaded, then the effect ran again as the open agency's
// file object changed (its shapes arriving) and put the newest year back. MBTA 2011 opened on 2026.
const agency = { slug: 'mbta', routes: [{ snapshots: [{ year: 2011 }, { year: 2020 }, { year: 2026 }] }] } as never;

function useHarness(open: { slug: string; agency: unknown } | null, linked: number) {
  const [selectedYear, setSelectedYear] = useState(0);
  const pendingUrlYearRef = useRef(linked);
  useHistoryYearUrl({
    active: true, historyData: [agency], openAgency: open as never, openAgencyHistory: (open?.agency ?? null) as never,
    selectedSlug: 'mbta', selectedRouteShortName: null, selectedYear, setSelectedYear, pendingUrlYearRef,
    regionFilter: new Set(), routeQuery: '', activeFilter: null,
  });
  return { selectedYear, setSelectedYear };
}

describe('a linked History year stays (CIV-6393)', () => {
  it('keeps ?year= when the open agency object changes after it applied', () => {
    const { result, rerender } = renderHook(({ open }) => useHarness(open, 2011), { initialProps: { open: { slug: 'mbta', agency } as { slug: string; agency: unknown } | null } });
    expect(result.current.selectedYear).toBe(2011);
    rerender({ open: { slug: 'mbta', agency } });
    expect(result.current.selectedYear).toBe(2011);
    // A few seconds later the agency's file is read again: a new object with the same years (the on-screen check's drop).
    rerender({ open: { slug: 'mbta', agency: structuredClone(agency) } });
    expect(result.current.selectedYear).toBe(2011);
  });

  it('a year picked later stays too, and no link opens on the newest year', () => {
    const { result, rerender } = renderHook(({ open }) => useHarness(open, 0), { initialProps: { open: { slug: 'mbta', agency } as { slug: string; agency: unknown } | null } });
    expect(result.current.selectedYear).toBe(2026);
    act(() => result.current.setSelectedYear(2020));
    rerender({ open: { slug: 'mbta', agency } });
    expect(result.current.selectedYear).toBe(2020);
  });
});
