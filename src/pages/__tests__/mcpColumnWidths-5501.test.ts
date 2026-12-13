/**
 * CIV-5501 (Ryan, twice: "coloums should be the same width in all the chats on the page should they not", then "these
 * columns are not the same wdith too"): every figure column on the MCP pages takes its width from DataTable's one
 * figureColumn, so no MCP page sets a column width of its own. The only widths a page may name are its word columns' (a
 * call's time and its tools), which hold text, not figures.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '..');
const files = readdirSync(dir).filter(f => /^mcp.*\.tsx?$/i.test(f));
const WORD_COLUMN_WIDTHS = ['CALL_WHEN_REM', 'CALL_TOOL_REM'];

describe('MCP pages: one shared column width (CIV-5501)', () => {
  it('finds the MCP page files', () => expect(files.length).toBeGreaterThan(3));
  it('no MCP page sets a figure column width of its own', () => {
    const offenders = files.flatMap(f => {
      const src = readFileSync(join(dir, f), 'utf8');
      const widths = [...src.matchAll(/\bwidth:\s*([A-Za-z_0-9.]+)/g)].map(m => m[1]).filter(w => !WORD_COLUMN_WIDTHS.includes(w));
      return [...widths.map(w => `${f}: width: ${w}`), ...(src.includes('PAGE_FIGURE_COLUMN_REM') ? [`${f}: PAGE_FIGURE_COLUMN_REM`] : [])];
    });
    expect(offenders).toEqual([]);
  });
});
