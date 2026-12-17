// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPARE_TAB_NAMES_BELOW, MAP_BELOW_TOP_BAR_DESKTOP, MAP_OVERLAY_VARS, compareSearchMaxWidth, compareSearchRoom, topBarExtra } from '../../../mapOverlayLayout';
import { compareCardPlace, MAP_APP_PAGE_COLUMN } from '../../../styles';
import { ModeTabLabel } from '../../../components/ModeTabLabel';
import { CompareSideSlot } from '../intervalParts';

// CIV-6286: under about 900 px wide the top bar's buttons wrap onto a second row, which sat on side B's heading.
describe("Compare's headings start below the top bar's last row", () => {
  it('counts only a row below the first, never a tall chip in it', () => {
    expect(topBarExtra(49, 49)).toBeNull();
    expect(topBarExtra(49, 55)).toBeNull();
    expect(topBarExtra(49, 90)).toBe('41px');
  });

  it("moves map B's heading, the card under it and Studio's full pages down by the same measured height, and leaves map A's where it is", () => {
    const { container } = render(<><CompareSideSlot side="A">a</CompareSideSlot><CompareSideSlot side="B">b</CompareSideSlot></>);
    const [a, b] = [...container.children].map(slot => slot.className);
    expect(b).toContain(MAP_BELOW_TOP_BAR_DESKTOP);
    expect(a).not.toContain(MAP_OVERLAY_VARS.topBarExtra);
    for (const place of [MAP_BELOW_TOP_BAR_DESKTOP, compareCardPlace(160).top, compareCardPlace(160).maxHeight, MAP_APP_PAGE_COLUMN]) expect(place).toContain(MAP_OVERLAY_VARS.topBarExtra);
  });

  it('is measured by the top bar every map app shares', () => {
    expect(readFileSync('src/appView/AppHeaderBar.tsx', 'utf8')).toContain('publishMapOverlayVar(MAP_OVERLAY_VARS.topBarExtra');
  });
});

// CIV-6323: under about 750 px the Mode and Agencies buttons slid over each other and off the screen.
describe('Compare leaves the Mode and Agencies buttons room in a narrow window', () => {
  it('keeps only the room the search box can use, up to just past the divider', () => {
    const room = compareSearchRoom(149, '18rem');
    expect(room).toEqual({ minWidth: 'min(18rem, calc(50vw + 0.75rem - 149px))', maxWidth: 'calc(50vw + 0.75rem - 149px)' });
    expect(compareSearchMaxWidth(149)).toBe('calc(50vw - 2px - 1.5rem - 149px)');
  });

  it("shows a folded tab's name under its button there, out of the row (CIV-398: never moves its neighbours), and only a folded one's", () => {
    const { container } = render(<><ModeTabLabel collapsed>History</ModeTabLabel><ModeTabLabel collapsed={false}>Compare</ModeTabLabel></>);
    expect([...container.querySelectorAll('[data-tab-folded]')].map(e => e.textContent)).toEqual(['History']);
    expect(COMPARE_TAB_NAMES_BELOW).toContain('[&_[data-tab-folded]]:absolute');
    expect(COMPARE_TAB_NAMES_BELOW).toContain('[&_[data-tab-folded]]:top-full');
    expect(COMPARE_TAB_NAMES_BELOW).toContain('[&_[data-tab-folded]]:w-max');
    expect(COMPARE_TAB_NAMES_BELOW).not.toContain('opacity');
    expect(container.querySelector('[data-tab-folded]')?.className).toMatch(/group-hover\/tab:opacity-100.*group-focus-visible\/tab:opacity-100/);
    expect(readFileSync('src/appView/AppHeaderBar.tsx', 'utf8')).toContain("compareActive ? COMPARE_TAB_NAMES_BELOW : ''");
  });
});
