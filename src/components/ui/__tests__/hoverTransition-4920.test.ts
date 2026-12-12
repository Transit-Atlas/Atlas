import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILTER_OPTION, HOVER_TRANSITION, ICON_BTN, LIST_ROW, LIST_ROW_PRIMARY, LIST_ROW_SPACED, TRANSITION_FAST } from '../../../styles';
import { chipRowClass } from '../Pill';

// CIV-4920 (Ryan: "The hover on here is not smmooth at all too"): shared hover classes ease on the one hover timing, and a
// hover changes colours only, never a size, so nothing moves.
describe('shared hover transition (CIV-4920)', () => {
  it('is colours on the fast timing', () => {
    expect(HOVER_TRANSITION).toBe(`transition-colors ${TRANSITION_FAST}`);
  });
  it('every shared row, pill and icon button uses it', () => {
    for (const cls of [FILTER_OPTION, ICON_BTN, LIST_ROW, LIST_ROW_SPACED, LIST_ROW_PRIMARY, chipRowClass(true), chipRowClass(false)]) {
      expect(cls).toContain(HOVER_TRANSITION);
      expect(cls).not.toMatch(/transition-all/);
    }
  });
  it('a chip row hovers by colour only: same border and padding either way', () => {
    const sizing = (cls: string) => cls.split(/\s+/).filter(c => /^(border|p[xytrbl]?-|m[xytrbl]?-)/.test(c) && !c.startsWith('border-[')).sort();
    expect(sizing(chipRowClass(true))).toEqual(sizing(chipRowClass(false)));
    for (const cls of [chipRowClass(true), chipRowClass(false)]) expect(cls).not.toMatch(/hover:(border-\d|p[xytrbl]?-|m[xytrbl]?-|font-|scale)/);
  });
  it('Pill and the chip menu take hover timing from the shared token, never typed by hand', () => {
    for (const file of ['../Pill.tsx', '../../Interval/ChipMenu.tsx', '../Reveal.tsx']) {
      const src = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(src).not.toMatch(/transition-colors'|transition-all|duration-\d/);
    }
  });
});
