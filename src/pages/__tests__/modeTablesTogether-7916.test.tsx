import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { agencyPageData, type AgencyPageRoute, type AgencyPageSummary } from '../../../shared/agencyPages';
import AgencyPage from '../AgencyPage';

// CIV-7916 (Ryan, 2026-12-29): an agency page's mode tables scroll sideways together, with the Route column in place at the left of each.
const route = (name: string, mode: number): AgencyPageRoute => ({ name, longName: null, mode, midday: 10, am: 10, pm: 10, evening: 10, overnight: null });
const KCATA: AgencyPageSummary = {
  slug: 'kcata', name: 'Kansas City Area Transportation Authority', displayName: 'KCATA (Kansas City)', city: 'Kansas City', region: 'Missouri', country: 'United States',
  routeCount: 4, span: { first: 5, last: 25 }, lastRefreshedAt: '2026-12-28', sat: true, sun: true, routes: [route('601', 0), route('24', 3), route('31', 3), route('F', 4)],
};
const open = () => {
  render(<MemoryRouter><AgencyPage data={agencyPageData(KCATA, [KCATA], null)} /></MemoryRouter>);
  const tables = screen.getAllByRole('table');
  return { tables, boxes: tables.map(t => t.parentElement!) };
};
/** A swipe, as the browser reports it: the box has moved, then says so. */
const swipe = (box: HTMLElement, to: number) => { box.scrollLeft = to; fireEvent.scroll(box); };

describe('the mode tables of an agency page', () => {
  it('all move to where any one of them is swiped', () => {
    const { boxes } = open();
    expect(boxes).toHaveLength(3);
    for (const [i, to] of [[0, 120], [2, 300], [1, 0]]) {
      swipe(boxes[i], to);
      expect(boxes.map(b => b.scrollLeft)).toEqual([to, to, to]);
    }
  });

  it('never pull back the one still being swiped, when a moved table reports late', () => {
    const { boxes } = open();
    swipe(boxes[0], 50);
    boxes[0].scrollLeft = 90; // moved on before the second table's event arrives
    fireEvent.scroll(boxes[1]);
    expect(boxes[0].scrollLeft).toBe(90);
    fireEvent.scroll(boxes[0]);
    expect(boxes.map(b => b.scrollLeft)).toEqual([90, 90, 90]);
  });

  it('keep the Route column, and only it, in place at the left', () => {
    for (const table of open().tables) for (const row of table.querySelectorAll('tr')) {
      const pinned = [...row.children].filter(cell => /\bsticky\b/.test(cell.className));
      expect(pinned).toEqual([row.children[0]]);
      expect(pinned[0].className).toMatch(/\bleft-0\b.*bg-\[var\(--bg-app\)\]/);
    }
  });

  it('fades the times beside the Route column only once swiped', () => {
    const { tables, boxes } = open();
    const moved = () => boxes.map(b => b.parentElement!.hasAttribute('data-moved'));
    for (const table of tables) {
      for (const row of table.querySelectorAll('tr')) expect(row.children[0].className).toMatch(/after:hidden .*in-data-moved:after:block/);
    }
    expect(moved()).toEqual([false, false, false]);
    swipe(boxes[0], 40);
    boxes.slice(1).forEach(b => fireEvent.scroll(b));
    expect(moved()).toEqual([true, true, true]);
    swipe(boxes[0], 0);
    boxes.slice(1).forEach(b => fireEvent.scroll(b));
    expect(moved()).toEqual([false, false, false]);
  });

  it('bring a header reached by keyboard out from behind the Route column, and in from the right edge', () => {
    const { tables: [table], boxes: [box] } = open();
    const at = (el: Element, left: number, right: number) => { el.getBoundingClientRect = () => ({ left, right, width: right - left, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) }); };
    const [, am, midday] = table.querySelectorAll('thead button');
    let byKeyboard = true;
    for (const header of [am, midday]) header.matches = ((selector: string) => selector === ':focus-visible' && byKeyboard) as Element['matches'];
    at(box, 0, 350);
    at(table.querySelector('th')!, 0, 140);
    box.scrollLeft = 200;
    at(am, 100, 150); // 80 px short of clearing the column and its 40 px fade
    fireEvent.focus(am);
    expect(box.scrollLeft).toBe(120);
    at(midday, 290, 340);
    fireEvent.focus(midday);
    expect(box.scrollLeft).toBe(150);
    at(midday, 200, 250);
    fireEvent.focus(midday);
    expect(box.scrollLeft).toBe(150);
    // A tap on a half-hidden header sorts by it, and leaves the tables where they are.
    byKeyboard = false;
    at(midday, 290, 340);
    fireEvent.focus(midday);
    expect(box.scrollLeft).toBe(150);
  });
});
