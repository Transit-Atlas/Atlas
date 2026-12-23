// @vitest-environment jsdom
// CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a dotted underline
// always comes with an explanation that shows at once, by mouse, keyboard or tap.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HintLabel from '../HintLabel';

afterEach(() => { cleanup(); vi.useRealTimers(); });
const SRC = resolve(__dirname, '../../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === '__tests__' ? [] : files(p)) : /\.tsx$/.test(n) ? [p] : [];
});
const isOpen = () => screen.queryByRole('tooltip')?.textContent === 'Why';

describe('a dotted label shows its explanation (CIV-6074)', () => {
  it('opens on hover and closes on leaving', () => {
    vi.useFakeTimers();
    render(<HintLabel hint="Why">Name</HintLabel>);
    const wrap = screen.getByText('Name').parentElement!;
    expect(isOpen()).toBe(false);
    fireEvent.pointerEnter(wrap);
    expect(isOpen()).toBe(true);
    fireEvent.pointerLeave(wrap);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(isOpen()).toBe(false);
  });
  // CIV-6829: a slanted move from a short name crosses a corner outside both.
  it('stays when the pointer comes back at once, and closes at once when another name opens', () => {
    vi.useFakeTimers();
    render(<><HintLabel hint="Why">Name</HintLabel><HintLabel hint="Other">Next</HintLabel></>);
    const [first, second] = ['Name', 'Next'].map(n => screen.getByText(n).parentElement!);
    fireEvent.pointerEnter(first);
    fireEvent.pointerLeave(first);
    fireEvent.pointerEnter(first);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(isOpen()).toBe(true);
    fireEvent.pointerLeave(first);
    fireEvent.pointerEnter(second);
    expect(screen.getAllByRole('tooltip').map(t => t.textContent)).toEqual(['Other']);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getAllByRole('tooltip').map(t => t.textContent)).toEqual(['Other']);
  });
  it('shows one box at a time when the keyboard opens one and the pointer another', () => {
    render(<><HintLabel hint="Why">Name</HintLabel><HintLabel hint="Other">Next</HintLabel></>);
    const [first, second] = ['Name', 'Next'].map(n => screen.getByRole('button', { name: n }));
    const shown = () => screen.getAllByRole('tooltip').map(t => t.textContent);
    fireEvent.pointerEnter(first.parentElement!);
    act(() => first.focus());
    act(() => second.focus()); // Tab, the pointer still on the first
    expect(shown()).toEqual(['Other']);
    fireEvent.pointerLeave(first.parentElement!);
    fireEvent.pointerEnter(first.parentElement!);
    expect(shown()).toEqual(['Why']);
  });
  it('Escape closes a box opened by hover, and nothing behind it', () => {
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    render(<HintLabel hint="Why">Name</HintLabel>);
    fireEvent.pointerEnter(screen.getByText('Name').parentElement!);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(behind).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(behind).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', behind);
  });
  it('a press on the box after a click on the name leaves it open', () => {
    render(<HintLabel hint="Why">Name</HintLabel>);
    const button = screen.getByRole('button', { name: 'Name' });
    fireEvent.pointerEnter(button.parentElement!);
    fireEvent.focus(button);
    fireEvent.blur(button);
    expect(isOpen()).toBe(true);
  });
  it('opens on keyboard focus, closes on Escape, opens on a tap', () => {
    render(<HintLabel hint="Why">Name</HintLabel>);
    const button = screen.getByRole('button', { name: 'Name' });
    fireEvent.focus(button);
    expect(isOpen()).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    fireEvent.click(button);
    expect(isOpen()).toBe(true);
  });
  // CIV-6105 round 3: a tile's name is set on one line (whitespace-nowrap); its explanation wrapped nowhere and ran past
  // its box. The box wraps its own text and never runs wider than the page.
  it('wraps its explanation inside a box no wider than the page', () => {
    render(<div className="whitespace-nowrap"><HintLabel hint="Why">Name</HintLabel></div>);
    fireEvent.focus(screen.getByRole('button', { name: 'Name' }));
    const tip = screen.getByRole('tooltip');
    expect(tip.className).toContain('whitespace-normal');
    expect(tip.className).toContain('break-words');
    expect(tip.className).toContain('max-w-[calc(100vw-2rem)]');
  });
  it('inside a clickable row a click opens the box here and never reaches the row, with the box at the right edge (copies item 8)', () => {
    const row = vi.fn();
    render(<div onClick={row}><table><tbody><tr><td><HintLabel hint="Why" align="right">12%</HintLabel></td></tr></tbody></table></div>);
    fireEvent.click(screen.getByRole('button', { name: '12%' }));
    expect(row).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    expect(screen.getByRole('tooltip').className).toContain('right-0');
    // CIV-6829: the open box lies over the rows; a click on it still opens the row's page.
    fireEvent.click(screen.getByRole('tooltip'));
    expect(row).toHaveBeenCalledTimes(1);
  });
  it('wraps a figure with its own markup, not only plain text (copies item 8)', () => {
    render(<HintLabel hint="Why">{'12%'} <span>late</span></HintLabel>);
    fireEvent.focus(screen.getByRole('button', { name: /12%/ }));
    expect(isOpen()).toBe(true);
  });
  it('the Live table and footnote explanations use HintLabel, not a browser title (copies item 8)', () => {
    const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
    const sites = ['apps/live/LiveAgencyPage.tsx', 'apps/live/components/sections/WorstStopsSection.tsx', 'apps/live/components/sections/LateByHourSection.tsx', 'apps/live/components/FiguresCard.tsx'];
    for (const p of sites) expect(read(p), p).toContain('<HintLabel');
    expect(read(sites[0])).not.toContain('<span title={`${countText(r.lateN)} trips this week`}>');
    expect(read(sites[1])).not.toContain('<span title={`${countText(s.n)} departures`}>');
    expect(read(sites[2])).not.toContain('title={`${countText(c.late.n)} departures`}');
    expect(read(sites[3])).not.toContain('title={title}');
  });
  it('no other file draws a dotted underline: HintLabel explains, MenuButton opens a menu', () => {
    const own = files(SRC).filter(p => /decoration-dotted|border-dotted|cursor-help/.test(readFileSync(p, 'utf8'))).map(p => relative(SRC, p)).sort();
    expect(own).toEqual(['components/ui/HintLabel.tsx', 'components/ui/MenuButton.tsx']);
  });
});
