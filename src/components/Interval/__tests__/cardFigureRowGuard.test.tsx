import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CardFigureRow from '../CardFigureRow';

/**
 * CIV-3973 (Ryan, 2026-12-03, on OC Transpo 40: "why is the one every xyz right justified but not the one under the shared
 * stretch", then "Then refactor"): the route card's Shared stretch line and its destination rows draw through one row
 * component (CardFigureRow), so their figures can't line up differently again.
 */
const SRC = join(__dirname, '../../..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : sourceFiles(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

describe('CIV-3973: one row layout for every route card row', () => {
  it('the route card draws its Shared stretch line and its destination rows with CardFigureRow', () => {
    const card = read('components/Interval/panels/RouteCardHeadway.tsx');
    expect(card).toMatch(/<CardFigureRow\s+label=\{group\.shared\.label\}/);
    expect(card).toMatch(/<CardFigureRow\s+labelWeight="regular"\s+label=\{row\.label\}/);
    // The only other row is the no-service line ("No trips from 9 AM–3 PM"), which has no figure.
    const direct = card.match(/<CardDirectionRow\b[^>]*/g) ?? [];
    expect(direct).toHaveLength(1);
    expect(direct[0]).toContain('label=""');
  });

  it('the stop card draws its Shared stretch row and its destination rows with CardFigureRow too', () => {
    const stop = read('components/Interval/panels/StopRouteGroup.tsx');
    expect(stop).not.toMatch(/<CardDirectionRow\b/);
    expect(stop.match(/<CardFigureRow\b/g)).toHaveLength(1);
    expect(stop).toMatch(/lines\.map\([\s\S]*<CardFigureRow[^>]*label=\{line\.label\}/);
  });

  it('no caller sets a row layout of its own: the wrap side is set in CardFigureRow only', () => {
    const offenders = sourceFiles(SRC)
      .filter(p => !p.endsWith('CardFigureRow.tsx') && !p.endsWith('RouteDirectionRow.tsx'))
      .filter(p => /wrappedValueSide/.test(readFileSync(p, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('a Shared stretch line and a destination row with the same long figure lay it out the same way (OC 40)', () => {
    const figure = { headway: 15, headwayLabel: 'every 15 min, with one 32 min gap' };
    const shared = render(<CardFigureRow label="Shared stretch" {...figure} />).container;
    const row = render(<CardFigureRow labelWeight="regular" label="to Elmvale" {...figure} />).container;
    const layout = (c: HTMLElement) => ({
      row: c.querySelector('div > div')?.className,
      value: c.querySelector('span[class*="inline-flex"]')?.className,
    });
    expect(layout(shared)).toEqual(layout(row));
  });
});
