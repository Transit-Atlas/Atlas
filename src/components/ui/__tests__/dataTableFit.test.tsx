import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import DataTable, { FIXED_COLUMN_REM, FIXED_FIRST_COLUMN_REM } from '../DataTable';

// CIV-4891 (Ryan: "dont wanna have to scroll sideways here too", the 10th report of a table scrolling sideways): from sm
// up, a table whose set widths don't fit its box fits the box instead; where they fit, nothing changes.
type Row = { id: string; app: string; a: number; b: number; c: number; d: number; e: number; f: number; g: number };
const rows: Row[] = [{ id: 'x', app: 'Claude with a long client name', a: 1, b: 22, c: 333, d: 4, e: 5, f: 6, g: 7 }];
const figures = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;
const columns = [
  { key: 'app', header: 'App', rowHeader: true, cell: (r: Row) => r.app },
  ...figures.map(k => ({ key: k, header: `Figure ${k}`, cell: (r: Row) => r[k] })),
];
const setRem = FIXED_FIRST_COLUMN_REM + figures.length * FIXED_COLUMN_REM;

let boxPx = 0;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => boxPx);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const table = (layout: 'page' | 'fill' | 'fixed') => {
  render(<div><DataTable layout={layout} rows={rows} rowKey={r => r.id} columns={columns} /></div>);
  return screen.getByRole('table');
};

describe('DataTable fits its box on desktop (CIV-4891)', () => {
  for (const layout of ['page', 'fill', 'fixed'] as const) {
    it(`${layout}: drops the set widths when they are wider than the box, with nothing to scroll`, () => {
      boxPx = (setRem - 10) * 16;
      const t = table(layout);
      expect(t.dataset.fit).toBe('tight');
      expect(t.className).toContain('table-auto');
      expect(t.className).not.toMatch(/min-w-\[var\(--table-min\)\]|table-fixed/);
      expect(t.getAttribute('style') ?? '').not.toMatch(/width/);
      expect(t.querySelector('colgroup')).toBeNull();
      // Figure columns as narrow as their figures; the names column wraps.
      expect(screen.getByRole('cell', { name: '333' }).className).toContain('w-px');
      expect(screen.getByRole('rowheader').className).toContain('break-words');
    });
  }

  it('keeps the set widths where they fit, so columns still line up across tables', () => {
    boxPx = (setRem + 10) * 16;
    const t = table('page');
    expect(t.dataset.fit).toBeUndefined();
    expect(t.querySelector('colgroup')).not.toBeNull();
  });

  it('page: keeps figures on one line, right-aligned', () => {
    boxPx = (setRem - 10) * 16;
    table('page');
    const cell = screen.getByRole('cell', { name: '22' }).className;
    expect(cell).toContain('whitespace-nowrap');
    expect(cell).toContain('text-right');
  });

  it('page: lets drawn content (tags) wrap in its narrow column, as CIV-3190 asked', () => {
    boxPx = (setRem - 10) * 16;
    const tagCols = [columns[0], { key: 'tags', header: 'Live', cell: () => <span><span>Recorded</span> <span>Report</span></span> }, ...columns.slice(1)];
    render(<div><DataTable layout="page" rows={rows} rowKey={r => r.id} columns={tagCols} /></div>);
    const cell = screen.getByText('Recorded').closest('td')!.className;
    expect(cell).toContain('w-px');
    expect(cell).not.toContain('whitespace-nowrap');
  });

  it('leaves phones scrolling sideways, as before (CIV-973)', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    boxPx = 300;
    expect(table('page').dataset.fit).toBeUndefined();
  });
});
