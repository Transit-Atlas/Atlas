import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every internal page lays its figure tiles out through the one FigureGrid in src/components/ui/FigureTile.tsx, never
// with a grid of its own, and never through the old FigureTiles rows or the SparkTile adapter. BuildStatsPage is
// allowed for now, with this note: another branch is changing that page and moves it onto FigureGrid later, so its
// imports keep working in the meantime (the compat adapter in charts/SparkTile and the compat props in FigureTile).
const SRC = resolve(__dirname, '../..');
const ALLOWED = new Set(['pages/BuildStatsPage.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('figure tiles go through the one grid', () => {
  it('no internal page (BuildStatsPage allowed for now, see above) lays out figure tiles with its own grid', () => {
    const bad: string[] = [];
    for (const path of files(join(SRC, 'pages'))) {
      const rel = relative(SRC, path);
      if (ALLOWED.has(rel)) continue;
      const s = readFileSync(path, 'utf8');
      if (/<SparkTile[\s>]/.test(s)) bad.push(`${rel}: <SparkTile> (use FigureTile)`);
      if (/<FigureTiles[\s>]/.test(s)) bad.push(`${rel}: <FigureTiles> (use FigureGrid)`);
      if (/<FigureTile[\s>]/.test(s) && !/<FigureGrid[\s>]/.test(s)) bad.push(`${rel}: <FigureTile> without <FigureGrid>`);
    }
    expect(bad).toEqual([]);
  });
});
