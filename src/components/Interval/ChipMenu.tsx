import { useCallback, createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, useMemo } from 'react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { PillLabelValue } from '../ui/PillCount';
import { ChevronDown } from 'lucide-react';
import { CURSOR_ARROW, FLOATING_CARD, PANEL_ENTER_TOP, TRANSITION_SLOW } from '../../styles';
import Reveal from '../ui/Reveal';
import ActiveDot from '../ui/ActiveDot';
import { MAP_TOP_BAR_SELECTOR } from '../../mapOverlayLayout';
import { topBarChipClass } from '../ui/topBarChip';
import { chipRowClass } from '../ui/Pill';
import SearchBox from '../ui/SearchBox';
import { searchFinds } from '../../../shared/searchFold';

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

/** An element's width when nothing stretches, squeezes or wraps it: read for a moment, then put back before anything is painted. */
function naturalWidth(el: HTMLElement): number {
  const { flex, width, minWidth, maxWidth } = el.style;
  Object.assign(el.style, { flex: '0 0 auto', width: 'max-content', minWidth: '0', maxWidth: 'none' });
  const natural = el.getBoundingClientRect().width;
  Object.assign(el.style, { flex, width, minWidth, maxWidth });
  return natural;
}

/** The gap kept between the top bar's left group and the chip row. */
const ROW_GAP_PX = 8;

/** A Compare side's header (CompareSideBar): its heading and its chip row share one outline, in the side's own width. */
const COMPARE_SIDE_SELECTOR = '[data-compare-side]';

/**
 * The width a Compare side leaves its chip row: the side, less the outline's own edges, the heading and the gap. A row whose
 * short form (`shortWidth`) is too wide for the heading's line already sits on a line of its own, with the side's whole width.
 */
function compareSideRoom(el: HTMLElement, side: HTMLElement, shortWidth: number): number {
  const outline = el.parentElement!;
  const edges = outline.offsetWidth - outline.clientWidth + parseFloat(getComputedStyle(outline).paddingLeft || '0') * 2;
  const ownLine = (side.parentElement ?? side).getBoundingClientRect().width - edges;
  let room = ownLine - ROW_GAP_PX;
  for (const child of Array.from(outline.children) as HTMLElement[]) if (child !== el) room -= naturalWidth(child);
  return shortWidth > room + 1 ? ownLine : room;
}

/**
 * The width a chip row may take in the top bar: the bar, less what its left group (logo, search, tabs) needs and what
 * sits beside the row. The left group stretches to fill the bar, so its own box says nothing about the room left over.
 * On a Compare side it is the room beside that side's heading (CIV-6136). Anywhere else nothing is measured.
 */
export function chipRowRoom(el: HTMLElement, shortWidth = 0): number {
  const bar = el.closest<HTMLElement>(MAP_TOP_BAR_SELECTOR);
  if (!bar) {
    const side = el.closest<HTMLElement>(COMPARE_SIDE_SELECTOR);
    return side ? compareSideRoom(el, side, shortWidth) : Infinity;
  }
  let room = bar.getBoundingClientRect().width - ROW_GAP_PX;
  for (const child of Array.from(bar.children) as HTMLElement[]) {
    room -= child.contains(el) ? child.getBoundingClientRect().width - el.getBoundingClientRect().width : naturalWidth(child);
  }
  return room;
}

const ChipRowsTogetherContext = createContext<{ allFit: boolean; report: (id: string, fits: boolean) => void } | null>(null);

/** Chip rows that always look alike (Compare's two sides, CIV-6136): every row shows its values, or none does. */
export function ChipRowsTogether({ children }: { children: ReactNode }) {
  const [tight, setTight] = useState<ReadonlySet<string>>(() => new Set());
  const report = useCallback((id: string, fits: boolean) => setTight(was => {
    if (was.has(id) !== fits) return was;
    const next = new Set(was);
    if (fits) next.delete(id); else next.add(id);
    return next;
  }), []);
  const value = useMemo(() => ({ allFit: tight.size === 0, report }), [tight, report]);
  return <ChipRowsTogetherContext.Provider value={value}>{children}</ChipRowsTogetherContext.Provider>;
}

/**
 * One measured answer for a chip row: true while every pill's value fits the room the row has, false (every pill
 * back to its short name, dot as usual) when the whole row would not fit. Never measured while a menu is open
 * (`frozen`), so the row cannot jump under it; a closing menu tries the long form again, since the pick may have
 * changed its width. Each answer is settled before the browser paints. Off (`enabled` false) is always the short form.
 */
export function useChipValuesFit(ref: RefObject<HTMLElement | null>, { enabled, frozen }: { enabled: boolean; frozen: boolean }): boolean {
  const together = useContext(ChipRowsTogetherContext);
  const id = useId();
  const [showValues, setShowValues] = useState(true);
  /** The long row's width, kept while short so the values come back only when the room does. */
  const needed = useRef(0);
  /** The short row's width, once it has been short: tells a Compare side whether the row has its own line. */
  const short = useRef(0);
  /** What the row really shows: its own answer, unless another row it goes with doesn't fit. */
  const shown = enabled && showValues && (together?.allFit ?? true);
  const showRef = useRef(shown);
  const frozenRef = useRef(frozen);
  useLayoutEffect(() => { showRef.current = shown; frozenRef.current = frozen; });
  const check = useCallback(() => {
    const el = ref.current;
    if (!el || frozenRef.current) return;
    if (showRef.current) needed.current = naturalWidth(el); else short.current = naturalWidth(el);
    setShowValues(needed.current <= chipRowRoom(el, short.current) + 1);
  }, [ref]);
  useLayoutEffect(() => {
    if (!enabled || frozen) return;
    if (showRef.current) check(); else setShowValues(true);
  }, [enabled, frozen, check]);
  useLayoutEffect(() => { if (enabled) check(); }, [enabled, shown, check]);
  const report = together?.report;
  useLayoutEffect(() => {
    report?.(id, !enabled || showValues);
    return () => report?.(id, true);
  }, [report, id, enabled, showValues]);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    const bar = el.closest(MAP_TOP_BAR_SELECTOR);
    const side = bar ? null : el.closest(COMPARE_SIDE_SELECTOR);
    const beside = bar ? bar.firstElementChild?.children : side ? el.parentElement?.children : undefined;
    for (const box of new Set([el, bar, side?.parentElement, ...Array.from(beside ?? [])])) if (box) ro.observe(box);
    return () => ro.disconnect();
  }, [ref, enabled, check]);
  return shown;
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
export function ChipMenu({ label, value, labelHasValue = false, active, open, onToggle, panelClassName, className = '', ariaLabel, title, width, arrow, up = false, children }: {
  label: ReactNode;
  /** The picked value shown light after the label while the row has room ("Frequency · 15 min"); none reads as today. A pill showing its value has no dot; its spoken name (`ariaLabel`) says the full value either way. */
  value?: ReactNode;
  /** The label already reads its value at every width (Time's "Now · Overnight"), so its dot goes with the other pills' dots. */
  labelHasValue?: boolean;
  active: boolean;
  open: boolean;
  onToggle: () => void;
  /** The dropdown's width (and scroll, for a long list). */
  panelClassName: string;
  className?: string;
  ariaLabel?: string;
  /** The pill's hover text, for what it doesn't spell out. */
  title?: string;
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
  useEscapeKey(() => { onToggle(); buttonRef.current?.focus(); }, open);
  const valuesFit = useContext(ChipValuesContext);
  const showValue = value !== undefined && valuesFit;
  return (
    <div className={`relative ${width ?? ''} ${className}`}>
      <button ref={buttonRef} onClick={onToggle} className={`${topBarChipClass(active)} ${width ? 'w-full' : ''}`} aria-label={ariaLabel} title={title} aria-haspopup="true" aria-expanded={open} aria-controls={open ? panelId : undefined}>
        {showValue ? <PillLabelValue label={label} value={value} /> : label}
        {arrow && <ChevronDown className={`ml-1 w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
        <ChipDot show={active && !(valuesFit && (labelHasValue || value !== undefined))} />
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
      <button key={o.key} type="button" disabled={o.disabled} onClick={() => onPick(o.key)} className={`${chipRowClass(o.key === value)}${o.disabled ? ` opacity-40 ${CURSOR_ARROW}` : ''}`} aria-pressed={o.key === value} aria-label={o.ariaLabel}>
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
  return (
    <>
      <SearchBox value={query} onChange={setQuery} placeholder={search.placeholder} autoFocus />
      <div className="max-h-64 overflow-y-auto custom-scrollbar flex flex-col gap-1">
        {rows(options.filter(o => searchFinds(query, [search.text(o)])))}
      </div>
    </>
  );
}
