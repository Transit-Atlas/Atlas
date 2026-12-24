import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-5733 (Ryan, 2026-12-14: "The transition when opening/closing apps/modes etc needs to be fixed here and refactored too i
 * think bc it doesnt exist right now in studio opening/closing live and i assume elsewhere too"; CIV-1567's fold had been
 * lost three ways). The top bar's chips fold in and out (ModeCollapse, ModeFoldIn) only while they stay one mounted row:
 *  1. one FilterChips in the top bar (HeaderControls), whatever the mode: a second instance remounts the row;
 *  2. no FilterChips variant for the top bar returns a chip tree of its own: every top-bar variant is the one CIV-1567 row;
 *  3. the map's top bar stays mounted under a Studio page (App never drops its portal for one);
 *  4. only HeaderControls and StudioChips draw into the top bar (StudioChips into ModeTransition's fold slot), and Studio's
 *     chips go through that slot (ModeFoldSlot).
 */
const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [relative(ROOT, p)] : [];
});

describe('top bar transition (CIV-5733)', () => {
  it('HeaderControls renders one FilterChips for every mode', () => {
    expect(read('src/apps/intervalView/HeaderControls.tsx').match(/<FilterChips\b/g)?.length).toBe(1);
  });
  it("FilterChips' top-bar variants are one row, with no early-return tree of their own", () => {
    const src = read('src/components/Interval/FilterChips.tsx');
    for (const v of ['studio', 'page', 'history', 'full']) expect(src, v).not.toMatch(new RegExp(`if \\(variant === '${v}'\\) \\{\\s*return`));
    expect(src).toMatch(/variant === 'full' \|\| variant === 'shared' \|\| variant === 'history' \|\| variant === 'studio' \|\| variant === 'page'/);
  });
  it('App keeps the top bar mounted under a Studio page', () => {
    expect(read('src/App.tsx')).toMatch(/headerPortalContainer=\{headerPortalEl\}/);
  });
  it('only HeaderControls and StudioChips portal chips into the top bar, and Studio fills it through ModeFoldSlot', () => {
    const portalsToHeader = walk(join(ROOT, 'src')).filter(f => /createPortal\([\s\S]{0,4000}?,\s*(headerPortal\w*|container)\s*,?\s*\)/.test(read(f)));
    expect(portalsToHeader.sort()).toEqual(['src/apps/intervalView/HeaderControls.tsx', 'src/apps/studio/StudioChips.tsx', 'src/components/ModeTransition.tsx']);
    const studio = read('src/apps/studio/Studio.tsx');
    expect(studio).toMatch(/<ModeFoldSlot container=\{headerPortal\}>/);
    expect(studio).not.toMatch(/<StudioChips container=\{headerPortal\}/);
  });
  it('the Settings gear is one shared button, not one copy per page', () => {
    // Studio's chips no longer draw a gear of their own (that copy swapped with the map's and blinked); the one
    // gear is HeaderControls', portalled into the shared bar's Settings slot, showing Studio's sections in Studio.
    expect(read('src/apps/studio/StudioChips.tsx')).not.toMatch(/StudioSettingsGear/);
    expect(read('src/apps/intervalView/HeaderControls.tsx')).toMatch(/settingsPortalContainer/);
    expect(read('src/appView/AppHeaderBar.tsx')).toMatch(/settingsPortalRef/);
    expect(read('src/apps/studio/Studio.tsx')).toMatch(/onSettingsSections/);
  });
  it("the top bar runs its folds by drawn frames, and CI opens and closes every app's tab in a real browser", () => {
    expect(read('src/appView/AppHeaderBar.tsx')).toMatch(/steadyFolds\(barRef\.current\)/);
    expect(read('.github/workflows/site-page-checks.yml')).toMatch(/scripts\/ci\/topBarFold\.ts/);
  });
});
