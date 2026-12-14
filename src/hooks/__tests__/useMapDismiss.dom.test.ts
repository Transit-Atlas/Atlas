import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { useMapDismiss } from '../useMapDismiss';

// CIV-3816 (#2115, Ryan 2026-12-02: "when i click outside this card too it doesnt lcose"): Live's route card closes on an
// empty-map click or Escape, as the regular map's card and History's panel do (CIV-2187 / #1748 was the same bug in Studio).
describe('a view closes its card when the map selection is dismissed (CIV-3816)', () => {
  it('closes on a new dismiss while shown, never on opening', () => {
    const onDismiss = vi.fn();
    const { rerender } = renderHook(({ k, active }) => useMapDismiss(k, active, onDismiss), { initialProps: { k: 3, active: true } });
    expect(onDismiss).not.toHaveBeenCalled();
    rerender({ k: 4, active: true });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores a dismiss while the view is hidden', () => {
    const onDismiss = vi.fn();
    const { rerender } = renderHook(({ k, active }) => useMapDismiss(k, active, onDismiss), { initialProps: { k: 0, active: false } });
    rerender({ k: 1, active: false });
    rerender({ k: 1, active: true });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('the map hands its dismiss to Live and History, and both close through this hook', () => {
    const src = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
    const app = src('App.tsx');
    expect(app).toMatch(/onMapDismiss=\{inHistory \|\| inLive \? handleMapDismiss : undefined\}/);
    expect(app.match(/dismissKey=\{mapDismissKey\}/g)).toHaveLength(2);
    expect(src('apps/live/liveVehicles/useLiveDirection.ts')).toMatch(/useMapDismiss\(dismissKey, active,/);
    expect(src('apps/History.tsx')).toMatch(/useMapDismiss\(dismissKey, active,/);
  });
});
