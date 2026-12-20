import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HintLabel from '../HintLabel';

// CIV-6399: on a 390px phone, the Live agency page's Late column hints (align="right") opened 42px past the page's left edge.
const PHONE = 390;
function layout(tipLeft: number, width = 224) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(PHONE);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.getAttribute('role') === 'tooltip') {
      const m = /translateX\((-?[\d.]+)px\)/.exec((this as HTMLElement).style.transform);
      const left = tipLeft + (m ? Number(m[1]) : 0);
      return { left, right: left + width, top: 0, bottom: 40, width, height: 40, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    }
    return { left: 150, right: 182, top: 0, bottom: 20, width: 32, height: 20, x: 150, y: 0, toJSON: () => ({}) } as DOMRect;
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
});
