import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3813 (#2113, Ryan 2026-12-02, picked 1: "keep it in Settings everywhere, and Live matches"): light/dark is a row in
// the main map's Settings menu (FilterPanel) and nowhere else; Live and Studio show that same menu.
const root = join(__dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const p = join(dir, name);
  if (statSync(p).isDirectory()) return name === '__tests__' ? [] : files(p);
  return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
});

describe('light/dark lives only in the Settings menu (CIV-3813)', () => {
  it('only the Settings menu draws the light/dark control', () => {
    const drawers = files(root).map(p => relative(root, p))
      .filter(p => p !== 'content/noticeCopy.ts')
      .filter(p => /TOGGLE_DARK_MODE_LABEL|setLightMode\(\s*!/.test(readFileSync(join(root, p), 'utf8')));
    expect(drawers).toEqual(['components/Interval/FilterPanel.tsx']);
  });

  it('Live shows the top bar\'s one Settings gear with App\'s general settings, never a gear of its own', () => {
    // Live's own gear sat under the top bar's left row, so clicks never reached it (2026-12-20 review): the bar's gear shows in Live.
    const live = readFileSync(join(root, 'apps/live/LiveVehicles.tsx'), 'utf8');
    expect(live).not.toMatch(/<FilterPanel/);
    const header = readFileSync(join(root, 'apps/intervalView/HeaderControls.tsx'), 'utf8');
    expect(header).toContain('const generalOnly = studioActive || liveActive;');
    expect(header).toContain('const gearShown = generalOnly || !hideFilterPanel;');
    expect(readFileSync(join(root, 'apps/Interval.tsx'), 'utf8')).toContain('liveActive={liveRoutesOnly}');
  });
});
