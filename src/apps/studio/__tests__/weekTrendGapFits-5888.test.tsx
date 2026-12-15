import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FigureWithCompared } from '../../live/components/FiguresCard';
import { STUDIO_WEEK_EXTRA_TEXT as T } from '../../../../shared/liveWording';

// CIV-5888 (#1840): Week by week's Typical gap cells ("22.4 min (scheduled 23 min)") ran past the card's right edge.
describe('Week by week\'s gap column fits the card (CIV-5888)', () => {
  it('draws the timetable\'s gap on its own line under the recorded one', () => {
    const { container } = render(<table><tbody><tr><td><FigureWithCompared main={T.gapCell(22.4)} compared={T.gapScheduled(23)} /></td></tr></tbody></table>);
    const lines = [...container.querySelectorAll('td > span')].map(s => s.textContent);
    expect(lines).toEqual([T.gapCell(22.4), T.gapScheduled(23)]);
    for (const s of container.querySelectorAll('td > span')) expect(s.className).toMatch(/\bblock\b/);
  });

  it('leaves the second line out where the timetable has no gap', () => {
    const { container } = render(<table><tbody><tr><td><FigureWithCompared main={T.gapCell(9)} /></td></tr></tbody></table>);
    expect(container.querySelectorAll('td > span')).toHaveLength(1);
  });

  it('the trend table uses the shared two-line figure, never the two figures on one line', () => {
    const src = readFileSync(resolve(__dirname, '../StudioWeekTrend.tsx'), 'utf8');
    expect(src).toMatch(/<FigureWithCompared main=\{T\.gapCell\(/);
    expect(T.gapCell(22.4)).not.toMatch(/scheduled/);
    // The week is a heading row over its figures, not a column squeezed beside four figures ("Nov 30–Dec 6" over 4 lines).
    expect(src).toMatch(/rowGroupLabel=\{r => /);
    expect(src).not.toMatch(/key: 'week'/);
  });
});
