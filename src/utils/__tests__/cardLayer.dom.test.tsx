// CIV-3807 (#2107, Ryan: "It wont let me lcick on "this route" either"): a click in a card's Report a problem form never counts
// as a click outside the card, so the card (and the form with it) stays open.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { CardReportButton } from '../../components/Interval/cardUi';
import { isInCardLayer } from '../cardLayer';

/** A card that closes on a click outside it, as the agency and on-demand cards do (Interval.tsx). */
function ClosingCard() {
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node) || isInCardLayer(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);
  return open ? <div ref={ref} data-testid="card"><CardReportButton title="Niagara on-demand" details="" /></div> : null;
}

describe('a card\'s Report a problem form (CIV-3807)', () => {
  it('"This route" opens its questions; the card behind it stays open', () => {
    render(<ClosingCard />);
    fireEvent.click(screen.getByRole('button', { name: /Report a problem/ }));
    const option = screen.getByRole('button', { name: /This route/ });
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    expect(screen.getByTestId('card')).toBeInTheDocument();
    expect(screen.getByText('What’s wrong with this route?')).toBeInTheDocument();
  });

  it('a click on the page outside both still closes the card', () => {
    render(<ClosingCard />);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('card')).toBeNull();
  });
});

// Every "click outside closes it" handler on the page either lets the card layer through or is listed here as one that
// never sits under a card's form (menus, the search box, the app links).
const NEVER_UNDER_A_CARD = new Set([
  'src/App.tsx', 'src/components/ui/MenuButton.tsx', 'src/components/Interval/ChipMenu.tsx', 'src/components/ModeUnavailableNote.tsx',
  'src/components/Interval/MapAttribution.tsx', 'src/lib/keyboardFocus.ts',
  // Its handler reads isMapContextOutsideClick, which lets the card layer through.
  'src/components/Interval/map/useMapContext.ts',
]);
const ROOT = join(__dirname, '../../..');
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('outside-click handlers let the card layer through (CIV-3807 guard)', () => {
  it('every document pointerdown/mousedown handler checks isInCardLayer or is listed as never under a card', () => {
    const missing = sourceFiles(join(ROOT, 'src'))
      .filter(path => /document\.addEventListener\('(pointerdown|mousedown)'/.test(readFileSync(path, 'utf8')))
      .map(path => relative(ROOT, path))
      .filter(path => !NEVER_UNDER_A_CARD.has(path) && !readFileSync(join(ROOT, path), 'utf8').includes('isInCardLayer('));
    expect(missing).toEqual([]);
  });
});
