import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPACT_TOP_BAR_QUERY, NARROW_TOP_BAR_QUERY } from '../../components/ModeTabLabel';
import { LARGE_TEXT_TABLET_QUERY, PHONE_MEDIA_QUERY } from '../../hooks/useMediaQuery';
import { DROPDOWN_PANEL, SIDEBAR_CARD_MAX_H, SIDEBAR_CARD_SLOT, compareCardPlace, sidebarFrameStyle } from '../../styles';
import { MAP_BELOW_TOP_BAR_DESKTOP, MORE_FILTERS_PANEL_SLOT } from '../../mapOverlayLayout';

// CIV-7578: with the browser's text set larger, cards covered the search box and the bottom pills, and a computer got half of
// the phone's layout.
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

describe('larger browser text (CIV-7578)', () => {
  it('keeps the layout widths in px, the phone one the same as the code\'s own', () => {
    const phoneMax = Number(/max-width: (\d+)px/.exec(PHONE_MEDIA_QUERY)![1]);
    expect(css).toContain(`--breakpoint-sm: ${phoneMax + 1}px;`);
    for (const size of ['md', 'lg', 'xl', '2xl']) expect(css).toMatch(new RegExp(`--breakpoint-${size}: \\d+px;`));
  });

  it('drops the wordmark on a tablet at the same text size as the lists change', () => {
    expect(css).toContain(`@media ${LARGE_TEXT_TABLET_QUERY} { @slot; }`);
  });

  it('measures the growth from each usual text size, so nothing moves at the usual one', () => {
    const base = /html\s*\{[^@]*?--text-grow: max\(0px, 1rem - ([\d.]+)px\);[^@]*?font-size: ([\d.]+)%/.exec(css)!;
    const computer = /html \{ font-size: ([\d.]+)%; --text-grow: max\(0px, 1rem - ([\d.]+)px\); \}/.exec(css)!;
    expect(Number(base[1])).toBeCloseTo(Number(base[2]) * 0.16, 5);
    expect(Number(computer[2])).toBeCloseTo(Number(computer[1]) * 0.16, 5);
  });

  it('folds the top bar at the same widths as before at the usual text size, and sooner at larger text', () => {
    const px = (query: string) => Number(/max-width: ([\d.]+)rem/.exec(query)![1]) * 16;
    expect(px(NARROW_TOP_BAR_QUERY)).toBe(1087);
    expect(px(COMPACT_TOP_BAR_QUERY)).toBe(815);
  });

  it('moves every card under the top bar down with the text, and shortens it to match', () => {
    const compare = compareCardPlace(160);
    const placed = sidebarFrameStyle(100, undefined, { top: 160 });
    for (const place of [...SIDEBAR_CARD_SLOT.split(' ').filter(c => /top-\[/.test(c)), ...SIDEBAR_CARD_MAX_H.split(' '), MAP_BELOW_TOP_BAR_DESKTOP, compare.top, compare.maxHeight, placed.top, placed.maxHeight]) {
      expect(place).toContain('var(--text-grow');
    }
  });

  it('starts Settings, About and More filters below every row the buttons wrap onto, and shortens them to match', () => {
    for (const panel of [DROPDOWN_PANEL, MORE_FILTERS_PANEL_SLOT]) {
      expect(panel).toMatch(/ ?top-\[calc\([\d.]+rem\+var\(--map-top-bar-extra,0px\)\)\]/);
      expect(panel).toMatch(/h-\[calc\(100d?vh-5\.5rem-var\(--map-top-bar-extra,0px\)\)\]/);
    }
    expect(MORE_FILTERS_PANEL_SLOT).toContain('overflow-y-auto');
  });

  it('folds the filters at one named width, the same as lg at the usual text size', () => {
    const rem = Number(/@custom-variant full-top-bar \(@media \(min-width: (\d+)rem\)\);/.exec(css)![1]);
    expect(css).toContain(`--breakpoint-lg: ${rem * 16}px;`);
    const chips = readFileSync(resolve(process.cwd(), 'src/components/Interval/FilterChips.tsx'), 'utf8');
    expect(chips).toContain('full-top-bar:');
    expect(chips).not.toMatch(/min-\[[\d.]+rem\]:/);
  });
});
