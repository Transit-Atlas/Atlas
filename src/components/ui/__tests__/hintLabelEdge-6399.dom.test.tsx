import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HintLabel from '../HintLabel';

// CIV-6399: on a 390px phone, the Live agency page's Late column hints (align="right") opened 42px past the page's left edge.
const PHONE = 390;
function layout(tipLeft: number, width = 224, nameTop = 0) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(PHONE);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(900);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.getAttribute('role') === 'tooltip') {
      const m = /translate\((-?[\d.]+)px(?:, (-?[\d.]+)(?:px)?)?\)/.exec((this as HTMLElement).style.transform);
      const left = tipLeft + (m ? Number(m[1]) : 0);
      const top = (this.className.includes('bottom-full') ? nameTop - 40 : nameTop + 20) + Number(m?.[2] ?? 0);
      return { left, right: left + width, top, bottom: top + 40, width, height: 40, x: left, y: top, toJSON: () => ({}) } as DOMRect;
    }
    return { left: 150, right: 182, top: nameTop, bottom: nameTop + 20, width: 32, height: 20, x: 150, y: nameTop, toJSON: () => ({}) } as DOMRect;
  });
}
afterEach(() => vi.restoreAllMocks());

describe('a hint stays inside the page at phone width (CIV-6399)', () => {
  it('a right-aligned hint near the left edge moves right to stay on the page', () => {
    layout(-42);
    render(<HintLabel hint="12 of 40 trips this week" align="right">30%</HintLabel>);
    act(() => { fireEvent.click(screen.getByRole('button')); });
    const tip = screen.getByRole('tooltip');
    const r = tip.getBoundingClientRect();
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(PHONE);
  });

  it('a hint already inside the page is left where it is', () => {
    layout(40);
    render(<HintLabel hint="12 of 40 trips this week">30%</HintLabel>);
    act(() => { fireEvent.click(screen.getByRole('button')); });
    expect(screen.getByRole('tooltip').style.transform).toBe('');
  });

  // CIV-6221: "about 8:04 PM" on the map's card sits near its right edge; the card cut the explanation off.
  it('a hint in a card that cuts off what sticks out stays inside the card', () => {
    layout(150);
    render(<div data-testid="card" style={{ overflowX: 'hidden' }}><HintLabel hint="Atlas worked this time out">about 8:04 PM</HintLabel></div>);
    const card = { left: 20, right: 300 };
    const rects = Element.prototype.getBoundingClientRect;
    screen.getByTestId('card').getBoundingClientRect = () => ({ ...rects.call(document.body), ...card }) as DOMRect;
    act(() => { fireEvent.click(screen.getByRole('button')); });
    const r = screen.getByRole('tooltip').getBoundingClientRect();
    expect(r.left).toBeGreaterThanOrEqual(card.left);
    expect(r.right).toBeLessThanOrEqual(card.right);
  });

  // CIV-6221: on a last row, the card's bottom edge cut the explanation's last lines off.
  const openInCard = (bottom: number, top = 100) => {
    layout(40, 224, 200);
    render(<div data-testid="card" style={{ overflowY: 'auto' }}><HintLabel hint="Atlas worked this time out">about 8:04 PM</HintLabel></div>);
    const rects = Element.prototype.getBoundingClientRect;
    screen.getByTestId('card').getBoundingClientRect = () => ({ ...rects.call(document.body), top, bottom }) as DOMRect;
    act(() => { fireEvent.click(screen.getByRole('button')); });
    return screen.getByRole('tooltip');
  };
  it('opens above the name when the card has no room below it', () => {
    expect(openInCard(250).className).toContain('bottom-full');
  });
  it('opens below the name when the card has room', () => {
    expect(openInCard(600).className).toContain('top-full');
  });

  // CIV-6750: a first row at the foot of the Live TTC page had 2px too little room above it, and the table's edge cut them off.
  it('moves over the name by what would be cut off, where neither side has room for all of it', () => {
    expect(openInCard(225, 162).getBoundingClientRect().top).toBe(162);
  });

  // CIV-6750: a gap outside the box closed it as the pointer crossed from the name to the box; the box holds the gap itself.
  it('leaves no gap between the name and its box, above or below', () => {
    for (const [bottom, padding] of [[250, 'pb-1'], [600, 'pt-1']] as const) {
      const tip = openInCard(bottom);
      expect(tip.className).toContain(padding);
      expect(tip.className).not.toMatch(/\bm[tby]-/);
      cleanup();
    }
  });
});
