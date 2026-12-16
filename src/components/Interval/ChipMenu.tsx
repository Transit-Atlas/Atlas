import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { FLOATING_CARD, PANEL_ENTER_TOP, TRANSITION_SLOW } from '../../styles';
import Reveal from '../ui/Reveal';
import ActiveDot from '../ui/ActiveDot';
import { topBarChipClass } from '../ui/topBarChip';
import { chipRowClass } from '../ui/Pill';
import SearchBox from '../ui/SearchBox';

/**
 * The top bar's chip with its dropdown, one for every map view (CIV-1828): the main map's Frequency, Day, Time and Mode
 * chips (FilterChips) and Studio's agency, route and time of day menus. A row of chips keeps one open at a time
 * (useChipRow); a click outside the row closes it.
 */

/** The dropdown under a chip. */
export const CHIP_PANEL = `absolute top-10 right-0 ${FLOATING_CARD} p-2 ${PANEL_ENTER_TOP} flex flex-col gap-1`;

/** A row in a chip's dropdown: the shared option style, kept with Pill (sharedUiGuard). */
export { chipRowClass } from '../ui/Pill';

/** The chip's set dot: it fades instead of being remounted (CIV-1567). */
export function ChipDot({ show }: { show: boolean }) {
  return <ActiveDot className={`transition-opacity ${TRANSITION_SLOW} ${show ? 'opacity-100' : 'opacity-0'}`} />;
}

/** Which chip of a row is open, and the row's box: a click outside it closes the open one. */
export function useChipRow<K extends string>() {
  const [openChip, setOpenChip] = useState<K | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openChip) return;
    const onClick = (e: MouseEvent) => {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) setOpenChip(null);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [openChip]);
  const toggle = (id: K) => setOpenChip(c => (c === id ? null : id));
  return { openChip, setOpenChip, toggle, rowRef };
}

/**
 * One chip and, while open, its dropdown. `active` fills the chip and shows its dot (a set value). `width` gives the chip
 * and its dropdown one shared width, so the chip is never narrower than its own list (CIV-1889). `arrow` adds the
 * chevron the phone "More" menu's button uses (ModeTab), for a chip that sits among the tabs and must not read as one.
 */
export function ChipMenu({ label, active, open, onToggle, panelClassName, className = '', ariaLabel, width, arrow, up = false, children }: {
  label: ReactNode;
  active: boolean;
  open: boolean;
  onToggle: () => void;
  /** The dropdown's width (and scroll, for a long list). */
  panelClassName: string;
  className?: string;
  ariaLabel?: string;
  /** One width (a Tailwind class) for the chip and its dropdown, which then lines up under it. */
  width?: string;
  /** A dropdown chevron after the label, turning up while open. */
  arrow?: boolean;
  /** The dropdown opens above the chip, for a chip in the map's bottom row (Studio Live's Views, CIV-3160). */
  up?: boolean;
  children: ReactNode;
}) {
  // CIV-6113: the popup state and Escape match the shared MenuButton, so a screen reader hears whether the menu is
  // open and Escape closes it with focus back on the chip. The panel is a plain popup (its rows are toggle buttons and
  // some hold a search box), not a menu, so `aria-haspopup` is generic rather than "menu".
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      // Stop the same Escape reaching Interval's window listener, which would also clear the card behind the menu.
      event.stopPropagation();
      onToggle();
      buttonRef.current?.focus();
    }
  };
  return (
    <div className={`relative ${width ?? ''} ${className}`} onKeyDown={onKeyDown}>
      <button ref={buttonRef} onClick={onToggle} className={`${topBarChipClass(active)} ${width ? 'w-full' : ''}`} aria-label={ariaLabel} aria-haspopup="true" aria-expanded={open} aria-controls={open ? panelId : undefined}>
        {label}
        {arrow && <ChevronDown className={`ml-1 w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
        <ChipDot show={active} />
      </button>
      {open && <div id={panelId} className={`${up ? CHIP_PANEL.replace('top-10', 'bottom-full mb-2') : CHIP_PANEL} ${panelClassName} ${width ? 'left-0 w-full' : ''}`}>{children}</div>}
    </div>
  );
}

/** One choice in a chip's dropdown: its key, what its row shows, and its spoken name where the row isn't plain text. */
/** `below`: a line shown directly under the row, only while the row is hovered, focused or picked (CIV-4570: Now's hint). */
export interface ChipOption { key: string; label: ReactNode; ariaLabel?: string; below?: ReactNode; disabled?: boolean }

/**
 * CIV-2003: a chip's dropdown rows, one for the main map's Frequency, Day and Time chips and Studio's menus: the shared row
 * style, the current one pressed. `search` puts the shared search box on top and scrolls the matching rows inside the
 * dropdown (the map's agency selector's shape), for a long list such as routes; `text` is what a row is found by.
 */
export function ChipOptions({ options, value, onPick, search }: {
  options: readonly ChipOption[];
  value: string;
  onPick: (key: string) => void;
  search?: { placeholder: string; text: (o: ChipOption) => string };
}) {
  const [query, setQuery] = useState('');
  const [pointed, setPointed] = useState<string | null>(null);
  const rows = (list: readonly ChipOption[]) => list.map(o => {
    const row = (
      <button key={o.key} type="button" disabled={o.disabled} onClick={() => onPick(o.key)} className={`${chipRowClass(o.key === value)}${o.disabled ? ' opacity-40 cursor-default' : ''}`} aria-pressed={o.key === value} aria-label={o.ariaLabel}>
        {o.label}
      </button>
    );
    if (!o.below) return <Fragment key={o.key}>{row}</Fragment>;
    // CIV-4920: the line under the row eases open and shut, and the pointer stays "on" the row while over its line, so
    // moving down onto it no longer shuts it and jumps the rows below (Ryan: "The hover on here is not smmooth at all too").
    const open = o.key === value || o.key === pointed;
    return (
      <div key={o.key} className="flex flex-col" onMouseEnter={() => setPointed(o.key)} onMouseLeave={() => setPointed(null)} onFocus={() => setPointed(o.key)} onBlur={() => setPointed(null)}>
        {row}
        <Reveal open={open}>{o.below}</Reveal>
      </div>
    );
  });
  if (!search) return <>{rows(options)}</>;
  const q = query.trim().toLowerCase();
  return (
    <>
      <SearchBox value={query} onChange={setQuery} placeholder={search.placeholder} autoFocus />
      <div className="max-h-64 overflow-y-auto custom-scrollbar flex flex-col gap-1">
        {rows(q ? options.filter(o => search.text(o).toLowerCase().includes(q)) : options)}
      </div>
    </>
  );
}
