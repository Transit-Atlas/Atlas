import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { legendLayoutProblems } from '../ci/mapLegendLayoutRules';

const box = (left: number, right: number, top = 0, bottom = 28) => ({ left, right, top, bottom });
const card = box(0, 300, -10, 40);

describe('map key layout (CIV-4908, CIV-4909, CIV-4910)', () => {
  it('passes numbers inside their own colours, all left-aligned, inside the card', () => {
    expect(legendLayoutProblems({ card, viewportWidth: 390, steps: [box(100, 140), box(140, 220)], numbers: [{ ...box(108, 126, 6, 22), text: '≤10' }, { ...box(148, 200, 6, 22), text: 'Infrequent' }] })).toEqual([]);
  });

  it('passes them all right-aligned', () => {
    expect(legendLayoutProblems({ card, viewportWidth: 390, steps: [box(100, 140), box(140, 220)], numbers: [{ ...box(114, 132, 6, 22), text: '≤10' }, { ...box(160, 212, 6, 22), text: 'Infrequent' }] })).toEqual([]);
  });

  it('catches a number outside its colour, mixed alignment, and a card too short', () => {
    const p = legendLayoutProblems({ card: box(0, 200, -10, 40), viewportWidth: 390, steps: [box(100, 140), box(140, 180), box(180, 230)], numbers: [{ ...box(145, 175, 6, 22), text: '≤10' }, { ...box(150, 160, 6, 22), text: '≤15' }, { ...box(200, 210, 6, 22), text: 'Infrequent' }] });
    expect(p).toContain('"≤10" is not inside its colour');
    expect(p).toContain('the numbers are not all aligned the same way in their colours');
    expect(p).toContain('the card does not wrap the bar and the numbers');
  });

  it('guard: number inside its colour element, one alignment, the pills\' shared height, readable text, card at content width', () => {
    const src = readFileSync(new URL('../../src/components/Interval/PersistentMapLegend.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/data-legend-step=\{i\}[^\n]*\n\s*<span data-legend-number=\{i\}>/);
    expect(src.match(/LEGEND_NUMBER_ALIGN = '(justify-start|justify-end)'/)).not.toBeNull();
    // CIV-4910: the key is one map pill (MapLegendCard pill, MAP_PILL_HEIGHT; mapPillHeight-4910 checks the card).
    expect(src).toMatch(/<MapLegendCard[\s\S]*?\bpill\b/);
    expect(src).not.toMatch(/\bh-7\b/);
    expect(src).toMatch(/color: readableTextOn\(tier\.color\)/);
    expect(src).toMatch(/className="w-max"/);
  });
});
