// CIV-5530 / CIV-5526 (Ryan: "what if we do a sparkline or two in here"): the one daily-count tile, its total, latest day and a bar per day.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SparkTile from '../SparkTile';

describe('SparkTile (CIV-5530)', () => {
  const days = [{ date: '2026-12-11', value: 2 }, { date: '2026-12-12', value: 0 }, { date: '2026-12-13', value: 5 }];
  const html = renderToStaticMarkup(<SparkTile label="Questions" days={days} totalLabel={() => 'in 7 days'} latestLabel={n => `${n} today`} dayText={d => `${d.date}: ${d.value}`} />);
  it('gives the total and the latest day', () => {
    expect(html).toContain('>7<');
    expect(html).toContain('in 7 days · 5 today');
  });
  it('draws one bar per day, named for screen readers', () => {
    expect(html.match(/role="listitem"/g)).toHaveLength(3);
    expect(html).toContain('2026-12-13: 5');
  });
});
