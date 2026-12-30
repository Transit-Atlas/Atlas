// CIV-7725 (Ryan: "like white really stands out here", then 1, the pale grey panels, with Build stats' chart on one too): a
// page's cards and chart panels share one softer shade; the white panel colour is only for what floats over the map.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CARD_SURFACE } from '../../../styles';
import { CHART_PANEL_PADDED, STORY_CHART_PANEL } from '../../../pages/pageStyles';

const SRC = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const sources = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === '__tests__' ? [] : sources(`${dir}/${e.name}`)) : /(?<!\.test)\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);
/** The white panel, by its colour or by the shared class that carries it. */
const WHITE_PANEL = /--bg-panel\b|\bSURFACE\b|\bbg-white\b/;

describe("a page's cards and chart panels are the pale grey, never white (CIV-7725)", () => {
  it('the light shade is the one Ryan picked, and dark keeps the panel colour', () => {
    const css = read('styles/index.css');
    expect([...css.matchAll(/--bg-card:\s*([^;]+);/g)].map(m => m[1])).toEqual(['#f5f5f5', 'var(--bg-panel)']);
  });
  it('the shared card and the chart panels take that shade', () => {
    expect(CARD_SURFACE).toContain('bg-[var(--bg-card)]');
    expect(CARD_SURFACE).not.toMatch(WHITE_PANEL);
    expect(read('components/ui/Card.tsx')).toMatch(/surface \? CARD_SURFACE : ''/);
    for (const panel of [STORY_CHART_PANEL, CHART_PANEL_PADDED]) expect(panel).toContain(CARD_SURFACE);
  });
  it('no page or page chart draws a white panel of its own', () => {
    const files = [...sources('pages'), ...sources('components/charts'), 'apps/ResearchPage.tsx', 'components/ui/Card.tsx', 'components/ui/FigureTile.tsx', 'components/ResearchTile.tsx'];
    expect(files).toContain('pages/BuildStatsPage.tsx');
    expect(files.filter(f => WHITE_PANEL.test(read(f)))).toEqual([]);
  });
  it("Build stats' Claude Chats chart sits on the shared card", () => {
    expect(read('pages/BuildStatsPage.tsx')).toMatch(/<Card tone="surface"[^>]*>\s*<ScatterPlot /);
  });
});
