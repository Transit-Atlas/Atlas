// CIV-6071 (Ryan, of Build stats' Work and By day cards: "These cards look different in terms of the background etc"): every
// figure card on the internal pages, plain or with bars, is the one shared card; none draws its own box or number size.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');

describe('one figure card on the internal pages (CIV-6071)', () => {
  it('the plain and the charted card share the frame, name, figure and line styles', () => {
    for (const f of ['components/ui/FigureTile.tsx', 'components/charts/SparkTile.tsx']) {
      const s = read(f);
      expect(s, f).toMatch(/<Card [^>]*tone="surface" padding="tight"/);
      for (const part of ['frame', 'name', 'value', 'line']) expect(s, `${f} ${part}`).toContain(`FIGURE_CARD.${part}`);
      expect(s, f).not.toMatch(/text-(lg|2xl|3xl|4xl) font-black|rounded-lg border/);
    }
  });
  it('the internal figure pages draw no card of their own', () => {
    for (const f of ['pages/BuildStatsPage.tsx', 'pages/mcp/McpOverview.tsx', 'pages/mcp/McpUsage.tsx']) expect(read(f), f).not.toMatch(/rounded-(lg|xl|2xl)|bg-\[var|border-\[var/);
  });
  it('Build stats shows each figure once (CIV-6070 / 6071)', () => {
    const s = read('pages/BuildStatsPage.tsx');
    for (const name of ['totalTokens', 'yourHours', 'aiHours', 'messages', 'commits']) expect(s.match(new RegExp(`C\\.${name}\\b`, 'g')), name).toHaveLength(1);
  });
  it('Build stats keeps every figure together in Overview, and its chart carries no total (CIV-6117)', () => {
    const s = read('pages/BuildStatsPage.tsx');
    const overview = s.slice(s.indexOf('id={SECTIONS[0].id}'), s.indexOf('id={SECTIONS[1].id}'));
    for (const name of ['totalTokens', 'yourHours', 'aiHours', 'messages', 'commits']) expect(overview, name).toContain(`C.${name}`);
    expect(s).toMatch(/<SparkTile chartOnly label=\{C\.tokensByDay\}/);
  });
});
