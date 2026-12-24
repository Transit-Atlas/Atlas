import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import DataTable, { type DataTableLayout } from '../DataTable';

// Atlas-Internal #1933: on Live's routes table, "same as the schedule" (a column that asks for one line) ran into the Bunching
// cell next to it. Wherever a table lays out at set widths, every cell wraps inside its own column, so no text can spill.
const rows = [{ id: 'a', v: 'same as the schedule' }];
const columns = [
  { key: 'id', header: 'Route', cell: (r: { id: string }) => r.id },
  { key: 'v', header: 'Trip time', className: 'whitespace-nowrap', cell: (r: { v: string }) => r.v },
  { key: 'w', header: 'Bunching', cell: () => '4%' },
];
const cells = (layout: DataTableLayout, narrowFit = false) =>
  [...render(<DataTable layout={layout} narrowFit={narrowFit} rows={rows} rowKey={r => r.id} columns={columns} />).container.querySelectorAll('tbody tr > *')].map(c => c.className);

describe('a table cell never spills into the next (#1933)', () => {
  it('set-width tables wrap every cell, even one that asks for one line', () => {
    for (const layout of ['fixed', 'fill', 'page'] as const) for (const c of cells(layout)) expect(c).toMatch(/(^| )!whitespace-normal break-words/);
  });
  it('a fitted table wraps from sm up, where it lays out at set widths, and keeps one line on phones', () => {
    for (const c of cells('page', true)) {
      expect(c).toContain('sm:!whitespace-normal sm:break-words');
      expect(c).not.toMatch(/(^| )!whitespace-normal/);
    }
  });
  it('a column that cuts its text short with "…" keeps its one line', () => {
    const cut = [{ key: 'id', header: 'Route', className: 'truncate', cell: (r: { id: string }) => r.id }, columns[2]];
    const c = render(<DataTable layout="page" rows={rows} rowKey={r => r.id} columns={cut} />).container.querySelector('tbody td')!.className;
    expect(c).toContain('truncate');
    expect(c).not.toContain('whitespace-normal');
  });
  it('a content table sizes columns to their text, so it keeps one line', () => {
    for (const c of cells('content')) expect(c).not.toContain('!whitespace-normal');
  });
});

// Tailwind only builds class names it finds written out whole in the source, so the wrap classes are never pieced together.
describe('the wrap classes are written out whole (#1933)', () => {
  it('DataTable names each one in full', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/ui/DataTable.tsx', 'utf8');
    for (const c of ['sm:!whitespace-normal sm:break-words', 'max-lg:!whitespace-normal max-lg:break-words', "' !whitespace-normal break-words'"]) expect(src).toContain(c);
  });
});
