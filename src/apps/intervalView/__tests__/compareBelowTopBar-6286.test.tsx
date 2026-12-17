// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_BELOW_TOP_BAR_DESKTOP, MAP_OVERLAY_VARS, topBarExtra } from '../../../mapOverlayLayout';
import { compareCardPlace, MAP_APP_PAGE_COLUMN } from '../../../styles';
import { CompareSideSlot } from '../intervalParts';

// CIV-6286: under about 900 px wide the top bar's buttons wrap onto a second row, which sat on side B's heading.
describe("Compare's headings start below the top bar's last row", () => {
  it('counts only a row below the first, never a tall chip in it', () => {
    expect(topBarExtra(49, 49)).toBeNull();
    expect(topBarExtra(49, 55)).toBeNull();
    expect(topBarExtra(49, 90)).toBe('41px');
  });

  it("puts both headings, the cards under them and Studio's full pages down by the same measured height", () => {
    const { container } = render(<><CompareSideSlot side="A">a</CompareSideSlot><CompareSideSlot side="B">b</CompareSideSlot></>);
    for (const slot of container.children) expect(slot.className).toContain(MAP_BELOW_TOP_BAR_DESKTOP);
    for (const place of [MAP_BELOW_TOP_BAR_DESKTOP, compareCardPlace(160).top, compareCardPlace(160).maxHeight, MAP_APP_PAGE_COLUMN]) expect(place).toContain(MAP_OVERLAY_VARS.topBarExtra);
  });

  it('is measured by the top bar every map app shares', () => {
    expect(readFileSync('src/appView/AppHeaderBar.tsx', 'utf8')).toContain('publishMapOverlayVar(MAP_OVERLAY_VARS.topBarExtra');
  });
});
