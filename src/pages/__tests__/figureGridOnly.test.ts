import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { changeLine } from '../../components/ui/FigureTile';
import { ANALYTICS_COPY as A } from '../../../shared/analyticsReport';
import { describe, expect, it } from 'vitest';

// CIV-6118: every internal page lays its figure tiles out through the one FigureGrid in src/components/ui/FigureTile.tsx, never
// with a grid of its own. CIV-6255 (Ryan: "each card has "Last 28 days" and also "Last 14 days" and another "last 28 days" so it
// is confusing"): a section names its period once, under its heading, and no tile repeats it.
const SRC = resolve(__dirname, '../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('figure tiles go through the one grid', () => {
  it('no internal page lays out figure tiles with its own grid', () => {
    const bad: string[] = [];
    for (const path of files(join(SRC, 'pages'))) {
      const rel = relative(SRC, path);
      const s = readFileSync(path, 'utf8');
      if (/<FigureTile[\s>]/.test(s) && !/<FigureGrid[\s>]/.test(s)) bad.push(`${rel}: <FigureTile> without <FigureGrid>`);
    }
    expect(bad).toEqual([]);
  });
  it('no tile names the period; the section line does, once (CIV-6255)', () => {
    expect([changeLine(281, 100), changeLine(5, 0)]).toEqual(['+181%', A.noEarlier]);
    expect(A.noEarlier).not.toMatch(/\d|days/);
    expect(A.window(28)).toBe('Last 28 days, compared with the 28 days before');
    const analytics = readFileSync(join(SRC, 'pages/AnalyticsPage.tsx'), 'utf8');
    expect(analytics.match(/C\.window\(/g)).toHaveLength(1);
    const naming = files(join(SRC, 'pages')).flatMap(path => (readFileSync(path, 'utf8').match(/<FigureTile\b[\s\S]*?\/>/g) ?? []).filter(t => /\b(days|window|period)\(|\.period\b|\.days\b|Last \d/.test(t)).map(t => `${relative(SRC, path)}: ${t}`));
    expect(naming).toEqual([]);
  });
});
