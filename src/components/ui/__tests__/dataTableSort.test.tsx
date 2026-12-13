import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DataTable, { cellSortValue } from '../DataTable';

const rows = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }];

describe('DataTable sortable headers', () => {
  it('makes only opted-in headers buttons, marks the sorted one with aria-sort, and reports clicks', () => {
    const onSort = vi.fn();
    render(<DataTable rows={rows} rowKey={r => r.id} sort={{ key: 'v', reversed: false }} onSort={onSort}
      columns={[{ key: 'id', header: 'Name', cell: r => r.id }, { key: 'v', header: 'Value', sortable: true, cell: r => r.v }]} />);
    expect(screen.queryByRole('button', { name: /Name/ })).toBeNull();
    const th = screen.getByRole('columnheader', { name: /Value/ });
    expect(th.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: /Value/ }));
    expect(onSort).toHaveBeenCalledWith('v');
  });

  it('shows ascending when the order is reversed', () => {
    render(<DataTable rows={rows} rowKey={r => r.id} sort={{ key: 'v', reversed: true }} onSort={() => {}}
      columns={[{ key: 'v', header: 'Value', sortable: true, cell: r => r.v }]} />);
    expect(screen.getByRole('columnheader', { name: /Value/ }).getAttribute('aria-sort')).toBe('ascending');
  });
});

// CIV-4628 (Ryan picked 1: every table sorts when you click a column header): a table the page doesn't sort sorts itself.
describe('cellSortValue reads figures, units, percentages and dates (CIV-4628)', () => {
  it('reads what a cell shows', () => {
    expect([cellSortValue('5,000'), cellSortValue('4%'), cellSortValue('12 min'), cellSortValue('—'), cellSortValue('Cara')]).toEqual([5000, 4, 720000, null, 'Cara']);
    expect((cellSortValue('Dec 4') as number) > (cellSortValue('Nov 18') as number)).toBe(true);
    expect(cellSortValue('Nov 18, 2025')).toBe(new Date(2025, 10, 18).getTime());
    expect([cellSortValue('905 ms'), cellSortValue('1.8 s'), cellSortValue('2 min')]).toEqual([905, 1800, 120000]);
  });
});

describe('DataTable sorts itself when the page gives no onSort (CIV-4628)', () => {
  const people = [{ id: 'x', name: 'Cara', calls: '1,200', link: 'b' }, { id: 'y', name: 'abe', calls: '30', link: 'a' }, { id: 'z', name: 'Bo', calls: '—', link: 'c' }];
  const names = () => screen.getAllByRole('row').slice(1).map(r => r.querySelector('td,th')!.textContent);
  const table = () => render(<DataTable rows={people} rowKey={r => r.id} columns={[
    { key: 'name', header: 'Name', cell: r => r.name },
    { key: 'calls', header: 'Calls', cell: r => r.calls },
    { key: 'open', header: 'Open', cell: r => <a href={`#${r.link}`}>{r.link}</a> },
    { key: 'link', header: 'Link', cell: r => <a href={`#${r.link}`}>{r.name}</a>, sortValue: r => r.link },
    { key: 'off', header: 'Off', sortable: false, cell: r => r.name },
    { key: 'act', header: '', cell: () => <button type="button">Stop</button> },
  ]} />);

  it('words sort A to Z, then turn round on a second click', () => {
    table();
    expect(names()).toEqual(['Cara', 'abe', 'Bo']);
    fireEvent.click(screen.getByRole('button', { name: /Name/ }));
    expect(names()).toEqual(['abe', 'Bo', 'Cara']);
    fireEvent.click(screen.getByRole('button', { name: /Name/ }));
    expect(names()).toEqual(['Cara', 'Bo', 'abe']);
  });

  it('figures written as text sort largest first, with an empty value last either way', () => {
    table();
    fireEvent.click(screen.getByRole('button', { name: /Calls/ }));
    expect(names()).toEqual(['Cara', 'abe', 'Bo']);
    fireEvent.click(screen.getByRole('button', { name: /Calls/ }));
    expect(names()).toEqual(['abe', 'Cara', 'Bo']);
  });

  it('a cell drawn by a component sorts by its text, sortValue wins over the text, and sortable: false or no header turns a column off', () => {
    table();
    fireEvent.click(screen.getByRole('button', { name: /Open/ }));
    expect(names()).toEqual(['abe', 'Cara', 'Bo']);
    fireEvent.click(screen.getByRole('button', { name: /Link/ }));
    expect(names()).toEqual(['abe', 'Cara', 'Bo']);
    expect(screen.queryByRole('button', { name: /Off/ })).toBeNull();
    expect(screen.getAllByRole('columnheader').at(-1)!.querySelector('button')).toBeNull();
  });

  it('the names column sorts as names, 1, 2, 10 first, never largest number first', () => {
    const routes = [{ id: 'a', n: '10 Downtown' }, { id: 'b', n: '2 Bowness' }, { id: 'c', n: '1 Crowfoot' }];
    render(<DataTable rows={routes} rowKey={r => r.id} columns={[{ key: 'n', header: 'Route', rowHeader: true, cell: r => <span>{r.n}</span> }]} />);
    fireEvent.click(screen.getByRole('button', { name: /Route/ }));
    expect(screen.getAllByRole('rowheader').map(c => c.textContent)).toEqual(['1 Crowfoot', '2 Bowness', '10 Downtown']);
  });

  it('a grouped table keeps its order and has no sort buttons', () => {
    render(<DataTable rows={people} rowKey={r => r.id} rowGroupLabel={r => (r.id === 'x' ? 'Group' : null)} columns={[{ key: 'name', header: 'Name', cell: r => r.name }]} />);
    expect(screen.queryByRole('button', { name: /Name/ })).toBeNull();
  });
});
