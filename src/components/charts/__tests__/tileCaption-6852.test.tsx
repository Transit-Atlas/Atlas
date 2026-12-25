// CIV-6849 (Ryan: "these also kinda overlap w the actual chart") and CIV-6852 ("i cant read these captions lol"): a tile's hover
// caption has its own room above the bars, is never cut, and no stacked bar grows past the chart into it.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FigureTile from '../../ui/FigureTile';

const DAYS = [{ date: 'Dec 11', value: 2 }, { date: 'Dec 12', value: 0 }, { date: 'Dec 13', value: 5 }];
const dayText = (d: { date: string; value: number }) => `${d.date}: ${d.value} hours`;

describe("a figure tile's hover caption", () => {
  it('is in full, in the flow above the bars, with nothing that cuts it or lays it over them', () => {
    render(<FigureTile name="Hours" value="7" sparkline={{ days: DAYS, dayText }} />);
    fireEvent.mouseEnter(screen.getAllByRole('listitem')[0]);
    const caption = screen.getByTestId('hover-readout');
    expect(caption).toHaveTextContent('Dec 11: 2 hours');
    const box = screen.getByTestId('tile-caption');
    expect(box.nextElementSibling?.contains(screen.getByRole('list'))).toBe(true);
    for (let el: Element | null = caption; el && el !== box.parentElement; el = el.parentElement) {
      expect(el.className).not.toMatch(/truncate|absolute|overflow-|line-clamp|whitespace-nowrap|(^| )-m|max-h-|(^| )h-/);
    }
  });
  it('keeps room for every day before any is hovered, so the bars stay put', () => {
    render(<FigureTile name="Hours" value="7" sparkline={{ days: DAYS, dayText }} />);
    expect(screen.queryByTestId('hover-readout')).toBeNull();
    expect(screen.getAllByTestId('tile-caption-room').map(e => e.textContent)).toEqual(DAYS.map(dayText));
  });
  it('sits at the foot of its tile, so bars stay level across a row when one caption needs two lines', () => {
    render(<FigureTile name="Hours" value="7" sparkline={{ days: DAYS, dayText }} />);
    expect(screen.getByTestId('tile-caption').parentElement).toHaveClass('mt-auto');
  });
  it('keeps a stacked bar, with its gaps and least heights, inside the chart', () => {
    const parts = ['a', 'b', 'c', 'd', 'e'].map(label => ({ label, color: 'red' }));
    const days = [[1e9, 1, 1, 1, 1], [5e8, 4e8, 1e8, 1, 4], [2e8, 2e8, 2e8, 2e8, 2e8]].map((p, i) => ({ date: `Dec ${i + 1}`, value: p.reduce((a, b) => a + b), parts: p }));
    render(<FigureTile name="Tokens" sparkline={{ days, dayText, parts, height: 76 }} />);
    for (const item of screen.getAllByRole('listitem')) {
      const bars = [...item.querySelectorAll<HTMLElement>('[style*="background"]')].map(b => parseFloat(b.style.height));
      expect(bars).toHaveLength(5);
      expect(bars.reduce((a, b) => a + b) + bars.length - 1).toBeLessThanOrEqual(76.001);
    }
  });
});
