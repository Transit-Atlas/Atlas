// CIV-5771 (Ryan, of the MCP usage tiles: "why do they look so different from the sparklines in the cards which is what i asked
// for"): the tiles draw through the route card sparkline's own column and bar (SparkBar.tsx), and a day with none keeps a short grey mark (CIV-5976).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SparkTile from '../SparkTile';
import { FALLBACK_GREY } from '../../../../shared/rules/colours';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('usage tiles draw the route card sparkline (CIV-5771)', () => {
  it('the card chart and the tile both render through the shared SparkBar and SparkColumns', () => {
    for (const file of ['../../Interval/HeadwaySparkline.tsx', '../../ui/FigureTile.tsx']) {
      // CIV-5976: the whole row now (SparkColumns, which draws SparkColumnBox), not only the column and bar.
      expect(src(file)).toMatch(/import \{[^}]*SparkBar[^}]*SparkColumns[^}]*\} from '(\.\.\/charts|\.)\/SparkBar'/);
      expect(src(file)).toMatch(/<SparkBar /);
    }
    // No bar of its own: the tile has no inline-styled bar span left.
    expect(src('../../ui/FigureTile.tsx')).not.toMatch(/<span aria-hidden="true" className=\{`block/);
    // The MCP overview tiles and the link dialog use the one tile.
    for (const file of ['../../../pages/mcp/McpOverview.tsx', '../../../pages/mcp/McpLinkDialog.tsx']) expect(src(file)).toMatch(/import FigureTile[^\n]*from '..\/..\/components\/ui\/FigureTile'/);
  });

  it('a day with none draws the short grey mark, and the first and last dates sit under the bars', () => {
    const days = [{ date: '2026-12-01', value: 0 }, { date: '2026-12-02', value: 3 }, { date: '2026-12-14', value: 0 }];
    const html = renderToStaticMarkup(<SparkTile label="Calls" days={days} totalLabel={() => 'in 14 days'} latestLabel={n => `${n} today`} dayText={d => `${d.date}: ${d.value}`} />);
    expect(html.match(/background:/g)).toHaveLength(3);
    expect(html.split(`height:3px;background:${FALLBACK_GREY}`)).toHaveLength(3);
    expect(html).toContain('Dec 1');
    expect(html).toContain('Dec 14');
  });
});
