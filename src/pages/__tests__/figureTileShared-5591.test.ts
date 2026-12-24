import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5591 (Ryan, 2026-12-14: "should we add smth like this to the mcp page at the top too"): the site usage page and the MCP
// Analytics page show one key-figure tile in the one FigureGrid, src/components/ui/FigureTile.tsx. This fails when either
// page stops using them or a screen defines its own figure tile or grid again.
const SRC = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(SRC, path), 'utf8');
const TILE_IMPORT = /import FigureTile, \{[^}]*\bchangeLine\b[^}]*\bFigureGrid\b[^}]*\} from '[./]*components\/ui\/FigureTile'/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('one shared figure tile', () => {
  it('the site usage page and the MCP overview both use it', () => {
    for (const path of ['pages/AnalyticsPage.tsx', 'pages/mcp/McpOverview.tsx']) expect(read(path), path).toMatch(TILE_IMPORT);
    expect(read('pages/McpTestingPage.tsx')).toMatch(/<Overview include=\{TESTING_INCLUDE\} who=\{who\} days=\{days\} onDays=\{setDays\} \/>/);
  });
  it('no other file defines a figure tile or its change line', () => {
    const own = files(SRC).filter(p => !p.endsWith(join('components', 'ui', 'FigureTile.tsx')));
    const defines = own.filter(p => /function (Figure|FigureTile|FigureGrid|changeLine)\b|const (Figure|FigureTile|FigureGrid|changeLine)\s*=/.test(readFileSync(p, 'utf8')));
    expect(defines.map(p => relative(SRC, p))).toEqual([]);
  });
});
