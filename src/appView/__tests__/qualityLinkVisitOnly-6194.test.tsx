// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_URL } from '../../../shared/urlSchema';
import { useAppSettings } from '../useAppSettings';

// CIV-6194: a shared link's ?quality=1 hides low-quality feeds for this visit only; it never becomes the opener's saved
// setting, as the map's other link filters don't (#891). The viewer's own change is saved.
const KEY = 'atlas_pref_hide_low_quality';

describe('the quality link lasts for the visit (CIV-6194)', () => {
  afterEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/'); });

  it('a link with ?quality=1 hides them without saving it', () => {
    window.history.replaceState(null, '', `/?${APP_URL.hideLowQuality.key}=1`);
    const { result } = renderHook(() => useAppSettings());
    expect(result.current.hideLowQuality).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('the saved setting is kept and comes back on the next visit without the link', () => {
    localStorage.setItem(KEY, 'false');
    window.history.replaceState(null, '', `/?${APP_URL.hideLowQuality.key}=1`);
    renderHook(() => useAppSettings());
    expect(localStorage.getItem(KEY)).toBe('false');
    window.history.replaceState(null, '', '/');
    const { result } = renderHook(() => useAppSettings());
    expect(result.current.hideLowQuality).toBe(false);
  });

  it('the viewer changing it saves it', () => {
    window.history.replaceState(null, '', `/?${APP_URL.hideLowQuality.key}=1`);
    const { result } = renderHook(() => useAppSettings());
    act(() => result.current.setHideLowQuality(false));
    expect(localStorage.getItem(KEY)).toBe('false');
  });

  it('without a link, the setting is saved as before', () => {
    const { result } = renderHook(() => useAppSettings());
    act(() => result.current.setHideLowQuality(true));
    expect(localStorage.getItem(KEY)).toBe('true');
  });
});
