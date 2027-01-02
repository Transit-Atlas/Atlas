import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Agency } from '../../../App';
import { AGENCY_PREF_STORAGE_KEY } from '../intervalParts';
import { useMapFilters } from '../useMapFilters';

const agencies = [{ slug: 'old-agency' }, { slug: 'new-agency' }, { slug: 'one' }, { slug: 'another-agency-with-a-long-name' }] as unknown as Agency[];
const filtersFor = (search: string) => {
  window.history.replaceState(null, '', `/${search}`);
  return renderHook(() => useMapFilters({ searchParams: new URLSearchParams(search), keptMapLink: null, agencies, onDemandAllowed: true }));
};

describe('the agency showing a moved route joins the link’s agencies (CIV-7897)', () => {
  beforeEach(() => localStorage.clear());
  it('turns it on, in the address too, where the link lists agencies', () => {
    const { result } = filtersFor('?agencies=old-agency&route=old-agency::138');
    expect([...result.current.selectedAgencies]).toEqual(['old-agency']);
    act(() => result.current.addAgencyToLink('new-agency'));
    expect([...result.current.selectedAgencies].sort()).toEqual(['new-agency', 'old-agency']);
    expect(new URLSearchParams(window.location.search).get('agencies')?.split(/[.,]/).sort()).toEqual(['new-agency', 'old-agency']);
    // The viewer's saved choice of agencies isn't touched by a link.
    expect(localStorage.length).toBe(0);
  });
  it('leaves the viewer’s own choice alone where the link lists none', () => {
    localStorage.setItem(AGENCY_PREF_STORAGE_KEY, JSON.stringify(['new-agency']));
    const { result } = filtersFor('?route=old-agency::138');
    const before = [...result.current.selectedAgencies];
    act(() => result.current.addAgencyToLink('new-agency'));
    expect(before.sort()).toEqual(['another-agency-with-a-long-name', 'old-agency', 'one']);
    expect([...result.current.selectedAgencies].sort()).toEqual(before);
  });
});
