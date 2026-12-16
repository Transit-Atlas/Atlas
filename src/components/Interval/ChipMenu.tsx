import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { PillLabelValue } from '../ui/PillCount';
import { ChevronDown } from 'lucide-react';
import { FLOATING_CARD, PANEL_ENTER_TOP, TRANSITION_SLOW } from '../../styles';
import Reveal from '../ui/Reveal';
import ActiveDot from '../ui/ActiveDot';
import { MAP_TOP_BAR_SELECTOR } from '../../mapOverlayLayout';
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

/**
 * Whether chips show their picked value beside their name ("Frequency · 15 min"), the one answer for a whole row:
 * a row shows every pill's value or none, so neighbours never disagree about the width (see useChipValuesFit).
 * A chip outside a measured row keeps its value shown.
 */
const ChipValuesContext = createContext(true);

/** The room a chip row has: the box it must stay inside, and the right edge it is anchored to while it grows and shrinks. */
export interface ChipRowRoom { left: number; right: number; anchorRight: number }

/** A chip row's room: in the top bar, from the bar's right edge back to the group on its left; elsewhere, its parent box. */
export function chipRowRoom(el: HTMLElement): ChipRowRoom {
  const rect = el.getBoundingClientRect();
  const bar = el.closest(MAP_TOP_BAR_SELECTOR);
  if (bar) {
    const barRect = bar.getBoundingClientRect();
    const keep = bar.firstElementChild?.getBoundingClientRect();
    return { left: keep ? keep.right + 8 : barRect.left, right: barRect.right, anchorRight: rect.right };
  }
  const parent = el.parentElement?.getBoundingClientRect();
  return parent ? { left: parent.left, right: parent.right, anchorRight: parent.right } : { left: 0, right: rect.right, anchorRight: rect.right };
}

/** Whether a row showing its pills' values stays inside its room (1px of slack for rounding). */
export const chipRowFits = (rect: { left: number; right: number }, room: ChipRowRoom): boolean =>
  rect.left >= room.left - 1 && rect.right <= room.right + 1;

/**
 * One measured answer for a chip row: true while every pill's value fits the room the row has, false (every pill
 * back to its short name, dot as usual) when the whole row would not fit. Measured once per width change (the row,
 * its top bar and its parent are watched; the row's own changes are watched for a new pick), and never while a menu
 * is open (`frozen`), so the row cannot jump under an open menu. Off (`enabled` false, the phone layout) is always
 * the short form. The long width is remembered while short, so the values come back only when the room is back.
 */
export function useChipValuesFit(ref: RefObject<HTMLElement | null>, { enabled, frozen }: { enabled: boolean; frozen: boolean }): boolean {
  const [showValues, setShowValues] = useState(true);
  const needed = useRef(0);
  const showRef = useRef(showValues);
  const frozenRef = useRef(frozen);
  const enabledRef = useRef(enabled);
  const checkRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    showRef.current = showValues;
    frozenRef.current = frozen;
    enabledRef.current = enabled;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled) { setShowValues(false); return; }
    if (!el) return;
    if (!showRef.current && needed.current === 0) setShowValues(true);
    const check = () => {
      if (frozenRef.current || !enabledRef.current) return;
      const node = ref.current ?? el;
      const room = chipRowRoom(node);
      const rect = node.getBoundingClientRect();
      if (showRef.current) {
        needed.current = Math.max(rect.width, node.scrollWidth);
        if (!chipRowFits(rect, room)) setShowValues(false);
      } else if (needed.current > 0 && room.anchorRight - room.left >= needed.current - 1) {
        setShowValues(true);
      }
    };
    checkRef.current = check;
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    const bar = el.closest(MAP_TOP_BAR_SELECTOR);
    if (bar) ro.observe(bar);
    if (el.parentElement) ro.observe(el.parentElement);
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check);
    mo?.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { ro.disconnect(); mo?.disconnect(); checkRef.current = () => {}; };
  }, [ref, enabled]);
  // A menu closing lifts the freeze: measure once for the room as it stands now.
  useEffect(() => { if (!frozen) checkRef.current(); }, [frozen]);
  return enabled && showValues;
}

/** Gives every chip inside one row the row's one measured answer (the row's own box is `fitRef`, its open menu freezes it). */
export function ChipValues({ fitRef, enabled, frozen, children }: { fitRef: RefObject<HTMLElement | null>; enabled: boolean; frozen: boolean; children: ReactNode }) {
  const showValues = useChipValuesFit(fitRef, { enabled, frozen });
  return <ChipValuesContext.Provider value={showValues}>{children}</ChipValuesContext.Provider>;
}

/** Which chip of a row is open, and the row's box: a click outside it closes it. */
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
export function ChipMenu({ label, value, active, open, onToggle, panelClassName, className = '', ariaLabel, width, arrow, up = false, children }: {
  label: ReactNode;
  /** The picked value shown light after the label while the row has room ("Frequency · 15 min"); none reads as today. A pill showing its value has no dot; its spoken name (`ariaLabel`) says the full value either way. */
  value?: ReactNode;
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
  const valuesFit = useContext(ChipValuesContext);
  const showValue = value !== undefined && valuesFit;
  return (
    <div className={`relative ${width ?? ''} ${className}`}>
      <button onClick={onToggle} className={`${topBarChipClass(active)} ${width ? 'w-full' : ''}`} aria-label={ariaLabel}>
        {showValue ? <PillLabelValue label={label} value={value} /> : label}
        {arrow && <ChevronDown className={`ml-1 w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
        <ChipDot show={active && !showValue} />
      </button>
      {open && <div className={`${up ? CHIP_PANEL.replace('top-10', 'bottom-full mb-2') : CHIP_PANEL} ${panelClassName} ${width ? 'left-0 w-full' : ''}`}>{children}</div>}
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
