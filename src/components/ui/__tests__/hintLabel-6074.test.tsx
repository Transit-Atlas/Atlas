// @vitest-environment jsdom
// CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a dotted underline
// always comes with an explanation that shows at once, by mouse, keyboard or tap.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import HintLabel from '../HintLabel';

afterEach(cleanup);
const SRC = resolve(__dirname, '../../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === '__tests__' ? [] : files(p)) : /\.tsx$/.test(n) ? [p] : [];
});
const isOpen = () => screen.queryByRole('tooltip')?.textContent === 'Why';

describe('a dotted label shows its explanation (CIV-6074)', () => {
  it('opens on hover and closes on leaving', () => {
    render(<HintLabel hint="Why">Name</HintLabel>);
    const wrap = screen.getByText('Name').parentElement!;
    expect(isOpen()).toBe(false);
    fireEvent.pointerEnter(wrap);
    expect(isOpen()).toBe(true);
    fireEvent.pointerLeave(wrap);
    expect(isOpen()).toBe(false);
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
  it('no other file draws a dotted underline: HintLabel explains, MenuButton opens a menu', () => {
    const own = files(SRC).filter(p => /decoration-dotted|border-dotted|cursor-help/.test(readFileSync(p, 'utf8'))).map(p => relative(SRC, p)).sort();
    expect(own).toEqual(['components/ui/HintLabel.tsx', 'components/ui/MenuButton.tsx']);
  });
});
