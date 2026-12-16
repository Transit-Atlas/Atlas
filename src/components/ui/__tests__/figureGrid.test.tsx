import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import FigureTile, { FigureGrid, figureGridColumns } from '../FigureTile';

describe('FigureGrid columns', () => {
  it('never leaves a lone tile on the last row, on a phone (1-2 columns) or wider', () => {
    // To 60: at 61 the columns tried (2/3/4, then the 5 fallback) can all leave one over; no page has that many tiles.
    for (let n = 1; n <= 60; n++) {
      const { phone, wide } = figureGridColumns(n);
      expect(phone, `n=${n} phone`).toBeLessThanOrEqual(2);
      for (const cols of [phone, wide]) {
        // A lone last-row tile is one left over after full rows (n mod cols = 1, with more tiles than columns).
        expect(cols === 1 || n <= cols || n % cols !== 1, `n=${n} cols=${cols}`).toBe(true);
      }
    }
  });
  it('the counts the pages use: 2 across for the link dialog, 3 wide for 5 (MCP, Diagnostics), 4 wide for 7 (Analytics)', () => {
    expect(figureGridColumns(2)).toEqual({ phone: 2, wide: 2 });
    expect(figureGridColumns(5)).toEqual({ phone: 1, wide: 3 });
    expect(figureGridColumns(7)).toEqual({ phone: 1, wide: 4 });
    // 13 and 25 leave one over at 4, 3 and 2 columns alike, so they take the 5-column fallback (17 takes 3, remainder 2).
    expect(figureGridColumns(13)).toEqual({ phone: 1, wide: 5 });
    expect(figureGridColumns(25)).toEqual({ phone: 1, wide: 5 });
    expect(figureGridColumns(17)).toEqual({ phone: 1, wide: 3 });
  });
  it('renders its tiles in one grid', () => {
    const html = renderToStaticMarkup(<FigureGrid tiles={[1, 2, 3, 4, 5].map(n => <FigureTile key={n} name={`Tile ${n}`} value={`${n}`} />)} />);
    expect(html).toContain('grid-cols-1 sm:grid-cols-3');
    expect(html.match(/<figure/g)).toHaveLength(5);
  });
});

describe('FigureTile (the one tile)', () => {
  it('keeps its figure and one short line, with the unit smaller beside the figure on the same line', () => {
    const html = renderToStaticMarkup(<FigureTile name="Time per visit" value="2.2" unit="min" note="-47% vs prior 28 days" />);
    expect(html).toContain('>2.2<');
    expect(html).toContain('>min<');
    expect(html).toContain('-47% vs prior 28 days');
    expect(html).toContain('whitespace-nowrap');
  });
  it('a long figure word is cut with its full text on hover', () => {
    const html = renderToStaticMarkup(<FigureTile name="Top source" value="City of Toronto open data" note="42% of visits" />);
    expect(html).toContain('title="City of Toronto open data"');
    expect(html).toContain('truncate');
  });
  it('a short figure a narrow tile can cut (a source name, a count) also has its full text on hover', () => {
    for (const value of ['DuckDuckGo', '(direct)', '12,345']) {
      const html = renderToStaticMarkup(<FigureTile name="Top source" value={value} note="42% of visits" />);
      expect(html, value).toContain(`title="${value}"`);
    }
    const withUnit = renderToStaticMarkup(<FigureTile name="Time per visit" value="123.4" unit="min" />);
    expect(withUnit).toContain('title="123.4 min"');
  });
});
