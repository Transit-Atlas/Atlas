/**
 * CIV-5501 (Ryan, twice: "coloums should be the same width in all the chats on the page should they not", then "these
 * columns are not the same wdith too"): every figure column on the MCP pages takes its width from DataTable's one
 * figureColumn, so no MCP page sets a column width of its own. The only widths a page may name are its word columns' (a
 * call's time and its tools), which hold text, not figures.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAGE_FIGURE_COLUMN_REM, PAGE_NAME_COLUMN_REM } from '../../components/ui/DataTable';
import { modelColumns, questionColumns, testColumns, versionColumns } from '../mcpTestColumns';

const dir = join(__dirname, '..');
const files = [
  ...readdirSync(dir).filter(f => /^mcp.*\.tsx?$/i.test(f)),
  // CIV-5532: the MCP pages' parts in src/pages/mcp/, and the two other internal pages with tables (Research, Diagnostics Performance).
  ...readdirSync(join(dir, 'mcp')).map(f => join('mcp', f)),
  'InternalResearchPage.tsx',
  'DiagnosticsPerformancePage.tsx',
];
/** Word columns (a time, a date, a list of tools) name their own width; they hold text, not figures. */
const WORD_COLUMN_WIDTHS = ['CALL_WHEN_REM', 'CALL_TOOL_REM', 'DATE_COLUMN_REM'];
/** Shared widths imported from DataTable: the fixed tables' first (name) column. */
const SHARED_WIDTHS = ['FIXED_FIRST_COLUMN_REM'];

describe('MCP pages: one shared column width (CIV-5501)', () => {
  it('finds the MCP page files', () => expect(files.length).toBeGreaterThan(3));
  it('no MCP page sets a figure column width of its own', () => {
    const offenders = files.flatMap(f => {
      const src = readFileSync(join(dir, f), 'utf8');
      const widths = [...src.matchAll(/\bwidth:\s*([A-Za-z_0-9.]+)/g)].map(m => m[1]).filter(w => !WORD_COLUMN_WIDTHS.includes(w) && !SHARED_WIDTHS.includes(w));
      return [...widths.map(w => `${f}: width: ${w}`), ...(src.includes('PAGE_FIGURE_COLUMN_REM') ? [`${f}: PAGE_FIGURE_COLUMN_REM`] : [])];
    });
    expect(offenders).toEqual([]);
  });
  it('a 7-figure results table fits the page column with the shared names width, so its set widths hold', () => {
    // The page's content column is about 51rem at lg; 7 figure columns plus the names floor must fit it (CIV-4891 drops them otherwise).
    expect(PAGE_NAME_COLUMN_REM + testColumns.slice(1).length * PAGE_FIGURE_COLUMN_REM).toBeLessThanOrEqual(50);
    for (const cols of [testColumns, modelColumns, versionColumns, questionColumns] as { width?: number }[][]) {
      expect(cols[0].width).toBe(PAGE_NAME_COLUMN_REM);
      expect(PAGE_NAME_COLUMN_REM + (cols.length - 1) * PAGE_FIGURE_COLUMN_REM).toBeLessThanOrEqual(50);
      for (const col of cols.slice(1)) expect(col.width).toBe(PAGE_FIGURE_COLUMN_REM);
    }
  });
});
