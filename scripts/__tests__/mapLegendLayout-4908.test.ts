import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { legendLayoutProblems } from '../ci/mapLegendLayoutRules';

const box = (left: number, right: number, top = 0, bottom = 28) => ({ left, right, top, bottom });
const card = box(0, 300, -10, 40);

describe('map key layout (CIV-4908, CIV-4909, CIV-4910)', () => {
  it('passes numbers inside their own colours, all left-aligned, inside the card', () => {
    expect(legendLayoutProblems({ card, pill: box(0, 220), rounded: false, viewportWidth: 390, steps: [box(100, 140), box(140, 220)], numbers: [{ ...box(108, 126, 6, 22), text: '≤10' }, { ...box(148, 200, 6, 22), text: 'Infrequent' }] })).toEqual([]);
  });

  it('passes them all right-aligned', () => {
    expect(legendLayoutProblems({ card, pill: box(0, 220), rounded: false, viewportWidth: 390, steps: [box(100, 140), box(140, 220)], numbers: [{ ...box(114, 132, 6, 22), text: '≤10' }, { ...box(160, 212, 6, 22), text: 'Infrequent' }] })).toEqual([]);
  });

  it('catches a number outside its colour, mixed alignment, and a card too short', () => {
    const p = legendLayoutProblems({ card: box(0, 200, -10, 40), pill: box(0, 230), rounded: false, viewportWidth: 390, steps: [box(100, 140), box(140, 180), box(180, 230)], numbers: [{ ...box(145, 175, 6, 22), text: '≤10' }, { ...box(150, 160, 6, 22), text: '≤15' }, { ...box(200, 210, 6, 22), text: 'Infrequent' }] });
    expect(p).toContain('"≤10" is not inside its colour');
    expect(p).toContain('the numbers are not all aligned the same way in their colours');
    expect(p).toContain('the card does not wrap the bar and the numbers');
  });

  it("catches the colours as a smaller pill inside the pill (CIV-4910: the key as it was until December 16)", () => {
    const p = legendLayoutProblems({ card, pill: box(0, 224, 0, 32), rounded: true, viewportWidth: 390, steps: [box(100, 140, 4, 28), box(140, 220, 4, 28)], numbers: [{ ...box(108, 126, 8, 24), text: '≤10' }, { ...box(148, 200, 8, 24), text: 'Infrequent' }] });
    expect(p).toEqual(['the colours are shorter than the pill', "the last colour stops short of the pill's right end", 'the colours have rounded ends of their own']);
  });

  it('guard: number inside its colour element, one alignment, the pills\' shared height, readable text, card at content width', () => {
    const key = readFileSync(new URL('../../src/components/Interval/PersistentMapLegend.tsx', import.meta.url), 'utf8');
    const src = readFileSync(new URL('../../src/components/ui/MapKeyPill.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/data-legend-step=\{i\}[^\n]*\n\s*<span data-legend-number=\{i\}>/);
    expect(src).toMatch(/const STEP = 'flex items-center justify-start /);
    expect(src.match(/data-legend-step=[^\n]*className=\{`\$\{STEP\} /g)).toHaveLength(2);
    // CIV-4910: the key is one map pill (MapKeyPill; mapPillHeight-4910 checks its height).
    expect(key).toMatch(/<MapLegendCard[\s\S]*?\bpill\b/);
    expect(src).not.toMatch(/\bh-7\b/);
    expect(src).toMatch(/color: readableTextOn\(step\.color\)/);
    expect(key).toMatch(/className="w-max"/);
  });
});
