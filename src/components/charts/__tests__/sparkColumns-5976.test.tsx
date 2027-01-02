// CIV-5976 (Ryan, 2026-12-15, of the MCP analytics Questions/Calls tiles: "Why do these still look different than the route card
// sparklines"; 2026-12-14 on CIV-5526: "Why do the sparklines look slightly different than in the route card"): the tiles draw
// the route card sparkline's own bar row (SparkColumns) and no bars of their own.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SPARKLINE_HOURS } from '../../../../shared/config';
import FigureTile from '../../ui/FigureTile';
import { sparkRowWidth } from '../SparkBar';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const days = (n: number) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, value: i % 5 === 0 ? 2 : 0 }));
const tile = (n: number) => renderToStaticMarkup(<FigureTile name="Questions" value="1" sparkline={{ days: days(n), dayText: d => `${d.date}: ${d.value}` }} />);

describe('usage tiles draw the route card sparkline row (CIV-5976)', () => {
  it('the card and the tile render their bar row through SparkColumns; neither lays out columns itself', () => {
    for (const file of ['../../Interval/HeadwaySparkline.tsx', '../../ui/FigureTile.tsx']) {
      expect(src(file)).toMatch(/<SparkColumns /);
      expect(src(file)).not.toMatch(/<SparkColumnBox |FULL_DAY_COLUMN_ROW/);
    }
    expect(src('../../ui/FigureTile.tsx')).not.toMatch(/<li |<ul |rounded-full|style=\{\{ height/);
  });

  it('no internal page or shared tile draws bars of its own: a page with a daily-count chart uses FigureTile', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
    const files = ['pages/', 'components/ui/'].flatMap(dir => (readdirSync(join(root, dir), { recursive: true }) as string[])
      .filter(f => f.endsWith('.tsx') && !f.includes('__tests__')).map(f => `${dir}${f}`));
    expect(files).toContain('pages/mcp/McpOverview.tsx');
    // A bar is a box given its height in numbers, an SVG rect, or the card's own bar; only FigureTile draws the last.
    const drawsBars = files.filter(f => /style=\{\{[^}]*\bheight:|<rect\b|<Spark(?:Bar|Columns|ColumnBox)\b|CARD_BAR_SHAPE/.test(readFileSync(join(root, f), 'utf8')));
    expect(drawsBars).toEqual(['components/ui/FigureTile.tsx']);
    for (const file of ['pages/mcp/McpOverview.tsx', 'pages/mcp/McpLinkDialog.tsx', 'pages/BuildStatsPage.tsx']) expect(readFileSync(join(root, file), 'utf8')).toMatch(/<FigureTile [^\n]*(?:\n[^\n]*)?sparkline=\{/);
  });

  it("the bars stand as close as the card's, however wide the tile; a chart with its own height fills its tile", () => {
    expect(sparkRowWidth(SPARKLINE_HOURS.length)).toBe(200);
    expect(tile(14)).toContain('max-width:117px');
    expect(tile(14)).toContain('min-width:min(100%, 117px)');
    const tall = renderToStaticMarkup(<FigureTile name="Tokens by day" sparkline={{ days: days(14), dayText: d => d.date, height: 76 }} />);
    expect(tall).not.toMatch(/max-width|min-width/);
  });

  it('a column per day and no empty ones, however many days', () => {
    for (const n of [7, 14, 28]) {
      const html = tile(n);
      expect(html.match(/role="listitem"/g)).toHaveLength(n);
      expect(html).not.toMatch(/aria-hidden="true" class="flex-1 min-w-0"/);
    }
  });
});
