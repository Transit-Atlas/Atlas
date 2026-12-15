// CIV-5976 (Ryan, 2026-12-15, of the MCP analytics Questions/Calls tiles: "Why do these still look different than the route card
// sparklines"; 2026-12-14 on CIV-5526: "Why do the sparklines look slightly different than in the route card"): the tiles draw
// the route card sparkline's own bar row (SparkColumns), at the card's spacing, and no bars of their own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SparkTile from '../SparkTile';
import { SPARKLINE_HOURS } from '../../../../shared/config';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const days = (n: number) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, value: i % 5 === 0 ? 2 : 0 }));
const tile = (n: number) => renderToStaticMarkup(<SparkTile label="Questions" days={days(n)} totalLabel={() => 'in days'} latestLabel={k => `${k} today`} dayText={d => `${d.date}: ${d.value}`} />);

describe('usage tiles draw the route card sparkline row (CIV-5976)', () => {
  it('the card and the tile render their bar row through SparkColumns; neither lays out columns itself', () => {
    for (const file of ['../../Interval/HeadwaySparkline.tsx', '../SparkTile.tsx']) {
      expect(src(file)).toMatch(/<SparkColumns /);
      expect(src(file)).not.toMatch(/<SparkColumnBox |FULL_DAY_COLUMN_ROW/);
    }
    expect(src('../SparkTile.tsx')).not.toMatch(/<li |<ul |rounded-full|style=\{\{ height/);
  });

  it('every internal page with a daily-count chart uses the one tile and draws no bars of its own', () => {
    for (const file of ['../../../pages/mcp/McpUsage.tsx', '../../../pages/mcp/McpLinkDialog.tsx']) {
      expect(src(file)).toMatch(/import SparkTile from '..\/..\/components\/charts\/SparkTile'/);
      expect(src(file)).not.toMatch(/<SparkBar |<SparkColumns |rounded-full|style=\{\{ height/);
    }
  });

  it('a day is one card hour wide: 14 days fill the last 14 of the card\'s 24 slots; more days than slots each take one', () => {
    const html14 = tile(14);
    expect(html14.match(/role="listitem"/g)).toHaveLength(14);
    expect(html14.match(/aria-hidden="true" class="flex-1 min-w-0"/g)).toHaveLength(SPARKLINE_HOURS.length - 14);
    const html28 = tile(28);
    expect(html28.match(/role="listitem"/g)).toHaveLength(28);
    expect(html28).not.toMatch(/aria-hidden="true" class="flex-1 min-w-0"/);
  });
});
