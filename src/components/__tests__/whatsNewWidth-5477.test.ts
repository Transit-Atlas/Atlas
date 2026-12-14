// CIV-5477 (Ryan picked 1, on "is there a width limit for this card or no"): the What's New panel takes the card column's
// shared width on a computer, never a width typed into the panel (it was 340 px).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIDEBAR_PANEL_WIDTH, SIDEBAR_PANEL_WIDTH_SM_UP } from '../../styles';

describe("What's New panel width (CIV-5477)", () => {
  it('uses the card column width, with no typed width of its own', () => {
    const src = readFileSync(join(__dirname, '../WhatsNewPanel.tsx'), 'utf8');
    expect(src).toContain('SIDEBAR_PANEL_WIDTH_SM_UP');
    expect(src).not.toMatch(/\bw-\[\d+px\]/);
    expect(SIDEBAR_PANEL_WIDTH).toContain(SIDEBAR_PANEL_WIDTH_SM_UP);
  });
});
