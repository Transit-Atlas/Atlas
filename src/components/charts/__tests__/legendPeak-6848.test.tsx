// CIV-6848 (Ryan, of the Build stats legend: "If I hover o er these here should in the chart it show the number beside the day that
// ai used the most in the last whatever this chart shows").
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../hooks/useElementWidth', () => ({ useElementWidth: () => [() => {}, 300] }));
import FigureTile from '../../ui/FigureTile';

const parts = [{ label: 'Claude', color: 'red' }, { label: 'Muse', color: 'blue' }, { label: 'Codex', color: 'green' }];
const days = [[50, 5, 0], [90, 0, 0], [40, 60, 0]].map((p, i) => ({ date: `Dec ${i + 1}`, value: p[0] + p[1] + p[2], parts: p }));
const tile = () => render(<FigureTile name="Tokens" sparkline={{ days, parts, dayText: d => d.date, partText: v => `${v}B`, height: 76 }} />);
const litDays = () => screen.getAllByRole('listitem').flatMap((item, i) => (item.querySelector('[data-testid="sparkline-hover-column"]') ? [i] : []));

describe("a legend entry's busiest day", () => {
  it('shows its figure while hovered, focused or tapped, with no day shaded, and nothing after', () => {
    tile();
    expect(screen.queryByTestId('part-peak')).toBeNull();
    for (const [name, text] of [['Claude', '90B'], ['Muse', '60B']] as const) {
      const entry = screen.getByRole('button', { name });
      fireEvent.mouseEnter(entry);
      expect(screen.getByTestId('part-peak')).toHaveTextContent(text);
      expect(litDays()).toEqual([]);
      fireEvent.click(entry);
      expect(screen.getByTestId('part-peak')).toHaveTextContent(text);
      fireEvent.mouseLeave(entry);
      expect(screen.queryByTestId('part-peak')).toBeNull();
    }
  });
  it('gives way to the caption of a day under the pointer', () => {
    tile();
    fireEvent.focus(screen.getByRole('button', { name: 'Muse' }));
    expect(screen.getByTestId('part-peak')).toHaveTextContent('60B');
    fireEvent.mouseEnter(screen.getAllByRole('listitem')[2]);
    expect(screen.getByTestId('hover-readout')).toHaveTextContent('Dec 3');
    expect(screen.queryByTestId('part-peak')).toBeNull();
  });
  it('sits over its day, inside the chart and clear of the bars', () => {
    tile();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Muse' }));
    const style = screen.getByTestId('part-peak').style;
    const left = parseFloat(style.left), width = parseFloat(style.width);
    expect(left).toBeGreaterThanOrEqual(200);
    expect(left + width).toBeLessThanOrEqual(300);
    const bars = [...screen.getAllByRole('listitem')[2].querySelectorAll<HTMLElement>('[style*="background"]')].map(b => parseFloat(b.style.height));
    expect(parseFloat(style.bottom)).toBeGreaterThan(bars.reduce((a, b) => a + b) + bars.length - 1);
  });
  it('says nothing for an entry with no figures', () => {
    tile();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Codex' }));
    expect(screen.queryByTestId('part-peak')).toBeNull();
  });
});
