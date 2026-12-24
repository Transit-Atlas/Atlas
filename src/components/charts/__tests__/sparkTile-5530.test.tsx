// CIV-5530 / CIV-5526 (Ryan: "what if we do a sparkline or two in here"): the one daily-count tile, its total, latest day and a bar per day.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import FigureTile from '../../ui/FigureTile';

describe('a figure tile with a bar per day (CIV-5530)', () => {
  const days = [{ date: '2026-12-11', value: 2 }, { date: '2026-12-12', value: 0 }, { date: '2026-12-13', value: 5 }];
  const html = renderToStaticMarkup(<FigureTile name="Questions" value="7" note="5 today" sparkline={{ days, dayText: d => `${d.date}: ${d.value}` }} />);
  it('gives its figure and its one line', () => {
    expect(html).toContain('>7<');
    expect(html).toContain('5 today');
  });
  it('draws one bar per day, named for screen readers', () => {
    expect(html.match(/role="listitem"/g)).toHaveLength(3);
    expect(html).toContain('2026-12-13: 5');
  });
});
