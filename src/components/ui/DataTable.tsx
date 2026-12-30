import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type Key, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { useOpenPath } from './AppLink';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { CURSOR_POINTER, HOVER_TRANSITION } from '../../styles';
import { SHORT_MONTHS } from '../../../shared/dateText';

export interface DataTableColumn<T> {
  key: string;
  /** Header content; may hold a sort button. */
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Extra classes for this column's body cells. */
  className?: string;
  /** Render the body cells of this column as row headers (th scope="row"). */
  rowHeader?: boolean;
  /** Fixed layout only: width in rem. Defaults to FIXED_FIRST_COLUMN_REM for the first column, FIXED_COLUMN_REM for the rest. */
  width?: number;
  /**
   * With the table's `sort` and `onSort`: the header sorts the table. Without them (CIV-4628) every column whose value can
   * be read sorts by itself; `false` turns that off for this column.
   */
  sortable?: boolean;
  /**
   * CIV-4628: the value a click on this header sorts by, when the cell isn't plain text or a number (a link, a button).
   * Numbers sort largest first, words A to Z; a second click turns it round; empty values always go last.
   */
  sortValue?: (row: T) => string | number | null | undefined;
  /** With `narrowFit`: leave this column out below the sm breakpoint (its figure can go in `rowTitle`). */
  narrowHide?: boolean;
  /**
   * `page` layout only (CIV-1787): from lg up, this column takes all the width the others leave; they size to their
   * content and the first column keeps its `width`. Below lg, where the page is too narrow for it, it is hidden.
   */
  grow?: boolean;
  /**
   * `page` layout only: this column holds words, not figures (a route, a direction), so it stays left-aligned where the
   * figure columns are right-aligned. The first column is always left-aligned.
   */
  align?: 'left';
}

type SortValue = string | number | null;

/** Times written with their unit ("905 ms", "1.8 s", "12 min") sort by their length, whatever the unit. */
const TIME_UNIT_MS: Record<string, number> = { ms: 1, s: 1000, sec: 1000, secs: 1000, min: 60_000, mins: 60_000, h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000 };
const MONTHS = SHORT_MONTHS.map(m => m.toLowerCase());

/**
 * CIV-4628: a cell's value for sorting, read from its text: a figure (leading number, with or without a unit or %:
 * "5,000", "4%", "12 min"), a date ("Dec 4", "Nov 18, 2025", newest first), words, or null when it has none ("—").
 */
export function cellSortValue(value: unknown): SortValue {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const figure = /^([-−]?\d[\d,]*(?:\.\d+)?)\s*([a-z]+)?/i.exec(text);
  if (figure) return Number(figure[1].replace(/,/g, '').replace('−', '-')) * (TIME_UNIT_MS[figure[2]?.toLowerCase() ?? ''] ?? 1);
  const date = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?\b/.exec(text);
  const month = date ? MONTHS.indexOf(date[1].toLowerCase()) : -1;
  if (date && month >= 0) return new Date(date[3] ? Number(date[3]) : new Date().getFullYear(), month, Number(date[2])).getTime();
  return /[\p{L}\p{N}]/u.test(text) ? text : null;
}

/** CIV-4628: rows in a column's order: numbers largest first, then words A to Z, empty values last; ties keep the incoming order. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, reversed: boolean): T[] {
  const rank = (v: SortValue) => (v == null ? 2 : typeof v === 'number' ? 0 : 1);
  return rows.map((row, i) => ({ row, i, v: value(row) })).sort((a, b) => {
    const ra = rank(a.v), rb = rank(b.v);
    if (ra !== rb || ra === 2) return ra - rb || a.i - b.i;
    const order = typeof a.v === 'number' ? (b.v as number) - a.v : (a.v as string).localeCompare(b.v as string, undefined, { numeric: true, sensitivity: 'base' });
    return (reversed ? -order : order) || a.i - b.i;
  }).map(x => x.row);
}

/** Which column the rows are sorted by. `reversed` is the second click: the table's own default order turned round. */
export interface DataTableSort {
  key: string;
  reversed: boolean;
}

/**
 * compact: small docs table, no row rules.
 * ruled: research table with a rule under the header and between rows.
 * card: dense diagnostics table inside a card, with row hover.
 */
const VARIANTS = {
  compact: {
    table: 'w-full text-left text-xs',
    thead: 'text-[var(--text-primary)]',
    headRow: '',
    th: 'py-1 font-bold',
    td: 'py-1',
    row: '',
    gap: true,
  },
  ruled: {
    table: 'w-full min-w-[34rem] text-left text-sm',
    thead: 'border-b border-[var(--border-primary)] text-xs text-[var(--text-dim)]',
    headRow: '',
    th: 'pb-3 font-black',
    td: 'py-4',
    row: 'border-b border-[var(--border-primary)] last:border-0',
    gap: true,
  },
  card: {
    table: 'w-full text-sm',
    thead: '',
    headRow: 'border-b border-[var(--border-primary)] text-left text-[var(--text-dim)]',
    th: 'px-4 py-3 font-medium whitespace-nowrap',
    td: 'px-4 py-2.5',
    row: `border-b border-[var(--border-primary)] last:border-0 hover:bg-[var(--bg-btn-hover)]/40 ${HOVER_TRANSITION}`,
    gap: false,
  },
} as const;

/** A linked or hover-lit row's tint under the pointer: the shared button hover colour. */
const ROW_HOVER = `hover:bg-[var(--bg-btn-hover)] ${HOVER_TRANSITION}`;

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => Key;
  variant?: keyof typeof VARIANTS;
  /** Screen-reader caption. */
  caption?: string;
  /**
   * How the columns are sized (CIV-984: one named layout instead of separate flags).
   * - `content` (default): each table sizes its columns to its own content.
   * - `fixed`: the first column has one set width and every other column the same set width, so columns line up across
   *   tables. The table is only as wide as its columns; leftover space stays empty on the right. Long first-column text wraps.
   * - `fill`: fixed widths, filling the container: the first column, and any column given a `width`, keep their width;
   *   the others share the rest equally, never narrower than the default. For a page whose other blocks span the full width.
   * - `page`: fills the container with the other columns at its right edge, right-aligned at their set width, and the
   *   first column takes what is left, so the last column lines up with links at the right of the section (area and
   *   agency pages, CIV-958). Below the set widths the table scrolls in its wrapper. On phones (below sm) it is the plain
   *   `fixed` layout instead (default widths, left-aligned), so a column cut off at the edge shows there is more to scroll
   *   to (CIV-973). Headers sit on their bottom line.
   */
  layout?: DataTableLayout;
  /**
   * With `layout="fill"` or `layout="page"`, phone widths (below sm): no minimum width, columns size to their content and
   * the ones marked `narrowHide` are left out, so the table fits its container without scrolling. From sm up it is the
   * layout asked for. Off by default: a `page` table without it scrolls sideways on a phone (the area and agency pages).
   */
  narrowFit?: boolean;
  /**
   * The whole row opens this page: it highlights on hover like a card list row and a click anywhere follows it. The
   * first and last cells get a little inner space for the highlight; give the wrapper `-mx-2` to keep the text in line.
   */
  rowHref?: (row: T) => string;
  /**
   * CIV-4890 (Ryan: "if i hover over one of the rows should it highlguthe row so its easier to see"): the row under the
   * pointer gets the linked rows' hover tint and inner space, without making the row a link (the MCP page's links table).
   */
  rowHover?: boolean;
  /**
   * Marks the current row (CIV-1827): the shared selected tint and edge (SELECTION_ACTIVE's colours, as on ListRow) plus
   * aria-current. Every row then gets the linked rows' small inner space, so the tint reaches past the text.
   */
  rowCurrent?: (row: T) => boolean;
  /** A quieter row (CIV-2939: Fleet's "Not on a trip"): its text in the muted colour, as secondary text elsewhere. */
  rowMuted?: (row: T) => boolean;
  /** Hover text for a whole row (where a column was left out on a phone, its figure). */
  rowTitle?: (row: T) => string | undefined;
  /**
   * Content opened under a row (a tester's latest calls on the MCP page): drawn in its own full-width row straight after
   * that row; null or undefined draws nothing.
   */
  rowDetail?: (row: T) => ReactNode;
  /**
   * A group's label, drawn as a full-width row heading straight before the row it returns one for (the first row of each
   * group, as on the MCP page's Tools table); null or undefined draws nothing.
   */
  rowGroupLabel?: (row: T) => ReactNode;
  /**
   * Every cell sits at the top of its row, so the first line of each column lines up where one cell wraps onto more
   * lines than the others (CIV-3522, Studio's Coverage table: the name beside two lines of Live tags). Off by default:
   * cells are vertically centred.
   */
  alignTop?: boolean;
  /**
   * CIV-7916 (Ryan, 2026-12-29): the first column stays at the left while the others scroll under it, on the page's own
   * background. On a phone it is PAGE_NAME_COLUMN_REM wide, so a whole column still fits beside it at 320px,
   * and at most widths the next one is cut off at the edge, which shows there is more (CIV-973).
   */
  pinFirst?: boolean;
  /** CIV-5993: smaller gaps between the columns, for a table in a sidebar card; heads and cells alike. */
  smallGaps?: boolean;
  /** Current sort, for the sortable columns' arrow and aria-sort. */
  sort?: DataTableSort;
  /**
   * Called with a sortable column's key when its header is clicked (or Enter / Space on it). Without it the table sorts
   * itself (CIV-4628, Ryan picked 1: every table sorts when you click a column header), except a table with
   * `rowGroupLabel`, whose groups would break apart.
   */
  onSort?: (key: string) => void;
}

/** Width of the first column in a fixed-layout table. One value for every table, so they all line up. */
export const FIXED_FIRST_COLUMN_REM = 16;
/** Width of every other column in a fixed-layout table. */
export const FIXED_COLUMN_REM = 8;
/** Width of a short figure column in a `page` table (a count, a percentage, minutes): the area page's mode columns and the Live tables' figures. */
export const PAGE_FIGURE_COLUMN_REM = 5.5;
/**
 * CIV-5501 (Ryan: "coloums should be the same width in all the chats on the page should they not"): a figure column (a count,
 * a rate, a time, a cost) at the one shared width, so every figure on a page lines up at the table's right edge.
 */
export const figureColumn = <T,>(col: DataTableColumn<T>): DataTableColumn<T> => ({ ...col, width: PAGE_FIGURE_COLUMN_REM });
/**
 * #1933 / CIV-6375: a figure written in a few words ("10 min slower", "Dec 15, 9:12 AM") at the one shared wider width, so
 * the longest usual value stays on one line now that set-width cells wrap; only longer text ("same as the schedule") wraps.
 */
export const PAGE_WIDE_FIGURE_COLUMN_REM = 7;
export const wideFigureColumn = <T,>(col: DataTableColumn<T>): DataTableColumn<T> => ({ ...col, width: PAGE_WIDE_FIGURE_COLUMN_REM });
/**
 * CIV-5501 (Ryan: "these columns are not the same wdith too"): the names column of a `page` table with many figure
 * columns. From sm up it still takes the width the figures leave; this smaller floor keeps a 7-figure table from counting
 * as too wide for its box, which drops every set width (CIV-4891) and left its figures narrow and uneven.
 */
export const PAGE_NAME_COLUMN_REM = 10;
export const nameColumn = <T,>(col: DataTableColumn<T>): DataTableColumn<T> => ({ ...col, width: PAGE_NAME_COLUMN_REM });
/** The small grey second line of a table cell: a wait's hours (CIV-1772), a part-week route's days (CIV-6757). */
export const mutedCellNote = (text: ReactNode): ReactNode => <span className="block text-xs font-normal text-[var(--text-muted)]">{text}</span>;

/** CIV-5532: a cell with no figure of its own ("Not scored", "Not recorded"), muted so the figures around it stand out. */
export const mutedCell = (text: ReactNode): ReactNode => <span className="text-[var(--text-muted)]">{text}</span>;

/**
 * A click anywhere on a linked row follows its link, and a middle, Cmd or Ctrl click opens it in a new tab. A click on a
 * link or button inside keeps its own behaviour, and so does selecting text in the row.
 */
function openRow(e: MouseEvent<HTMLTableRowElement>, href: string, open: (path: string) => void) {
  if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
  // Row links are Atlas paths only ("/agencies/ttc"): anything else, including protocol-relative "//host", is ignored.
  if (!/^\/(?!\/)[\w\-./?=&%#~]*$/.test(href)) return;
  if (e.button === 1 || e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
  else if (e.button === 0) open(href);
}

export type DataTableLayout = 'content' | 'fixed' | 'fill' | 'page';

/** A table row's current-row marker: SELECTION_ACTIVE's tint, its left edge drawn inside the row (a row has no border box). */
const SELECTION_ROW = 'bg-[var(--selection-active-bg)] shadow-[inset_2px_0_0_var(--selection-active-border)]';

/** A pinned column's fade over what slides under it: ScrollX's right-hand one turned round, shown while the box is scrolled away from its start. */
const PINNED_FADE = "after:pointer-events-none after:absolute after:inset-y-0 after:left-full after:hidden after:w-10 after:bg-gradient-to-r after:from-[var(--bg-app)] after:to-transparent after:content-[''] in-data-moved:after:block";
/** The fades' width in pixels (`w-10`, 2.5rem). */
const fadePx = () => 2.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** Scrolls a header reached by keyboard clear of the pinned column and the fades: a browser takes one behind the pinned column for visible. */
function clearOfPin({ currentTarget: header }: FocusEvent<HTMLElement>) {
  // A tap focuses the header too, and must sort, not move the tables under the finger.
  if (!header.matches(':focus-visible')) return;
  const table = header.closest('table'), box = table?.parentElement;
  if (!table || !box) return;
  const at = header.getBoundingClientRect(), fade = fadePx();
  const over = at.left - table.rows[0].cells[0].getBoundingClientRect().right - fade, past = at.right - box.getBoundingClientRect().right + fade;
  if (over < 0 || past > 0) box.scrollLeft += past > 0 ? Math.min(past, over) : over;
}

/** Plain data table. Wrap it in an overflow-x-auto element where it may be wider than its container. */
export default function DataTable<T>({ columns, rows: givenRows, rowKey, variant = 'compact', caption, layout = 'content', narrowFit = false, rowHref, rowHover = false, rowCurrent, rowMuted, rowTitle, rowDetail, rowGroupLabel, alignTop = false, smallGaps = false, sort: givenSort, onSort: givenOnSort, pinFirst = false }: DataTableProps<T>) {
  const openPath = useOpenPath();
  // CIV-4628: a table the page doesn't sort sorts itself by any column whose values can be read.
  // Values come from a column's `sortValue`, else from each cell's text as drawn, so a link, route badge or period cell
  // sorts by what it shows.
  const [ownSort, setOwnSort] = useState<(DataTableSort & { values: Map<string, SortValue> }) | null>(null);
  const [readable, setReadable] = useState('');
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const self = !givenOnSort && !rowGroupLabel;
  const readColumn = (i: number) => {
    const col = columns[i];
    const values = new Map<string, SortValue>();
    if (col.sortValue) { for (const r of givenRows) values.set(String(rowKey(r)), cellSortValue(col.sortValue(r) ?? null)); return values; }
    // The names column (row headers, or the first column) sorts as names, 1, 2, 10 then A to Z, never as figures.
    const names = col.rowHeader || i === 0;
    bodyRef.current?.querySelectorAll<HTMLTableRowElement>(':scope > tr[data-sort-key]').forEach(tr => {
      const text = tr.cells[i]?.textContent?.trim() ?? '';
      values.set(tr.dataset.sortKey!, names ? (/[\p{L}\p{N}]/u.test(text) ? text : null) : cellSortValue(text));
    });
    return values;
  };
  // CIV-5033: no dependency list on purpose: it measures the drawn cells after every render (rows can change under the same columns);
  // setReadable keeps the same value when nothing changed, so it never loops.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!self) return;
    // A column with no header (a row's buttons) has nothing to sort by.
    const keys = columns.filter((c, i) => c.sortable !== false && c.header != null && c.header !== '' && [...readColumn(i).values()].some(v => v != null)).map(c => c.key).join('\n');
    setReadable(prev => (prev === keys ? prev : keys));
  });
  const sortableCols = new Set(self ? readable.split('\n').filter(Boolean) : columns.filter(c => c.sortable).map(c => c.key));
  const sort = self ? (ownSort ? { key: ownSort.key, reversed: ownSort.reversed } : undefined) : givenSort;
  const onSort = self
    ? (key: string) => setOwnSort(s => (s?.key === key ? { ...s, reversed: !s.reversed } : { key, reversed: false, values: readColumn(columns.findIndex(c => c.key === key)) }))
    : givenOnSort;
  const rows = self && ownSort && sortableCols.has(ownSort.key) ? sortRows(givenRows, r => ownSort.values.get(String(rowKey(r))) ?? null, ownSort.reversed) : givenRows;
  const fixed = layout !== 'content';
  const fill = layout === 'fill';
  const v = VARIANTS[variant];
  const widths = columns.map((col, i) => col.width ?? (i === 0 ? FIXED_FIRST_COLUMN_REM : FIXED_COLUMN_REM));
  const end = layout === 'page';
  const fit = narrowFit && (fill || end);
  const shown = columns.map(c => !(fit && c.narrowHide));
  // The last column drawn on a phone carries no gap on its right.
  const lastNarrow = shown.lastIndexOf(true);
  const pad = (i: number) => (v.gap && i < columns.length - 1 ? (fit && i !== lastNarrow ? ' pr-3 sm:pr-4' : fit ? ' pr-0 sm:pr-4' : smallGaps ? ' pr-2' : ' pr-4') : '');
  const hide = (i: number) => (fit && columns[i].narrowHide ? ' max-sm:hidden' : '') + (end && columns[i].grow ? ' max-lg:hidden' : '');
  // A growing column (CIV-1787): from lg up the table lays out by content and that column takes the rest.
  const grows = end && !fit && columns.some(c => c.grow);
  // From sm up, right-aligned columns take their gap on the left; the last one has none on the right, so it meets the edge.
  // The last column sets no right padding of its own, so a linked row's `pr-2` (rowEdge) still lines it up with the edge.
  // The names column keeps a wider gap before the first figure column, so a long name doesn't run up against it (CIV-973).
  // A column of words (`align: 'left'`) keeps its gap on the right and is not right-aligned.
  // With `narrowFit`, phones get the fitted table's smaller gaps and none after the last column drawn.
  const words = (i: number) => columns[i].align === 'left';
  const pageGap = (i: number) => (fit
    ? `${i === lastNarrow ? '' : ' max-sm:pr-3'}${i < columns.length - 1 && words(i) ? ' sm:pr-4' : ''}`
    : i < columns.length - 1 ? (words(i) ? ' pr-4' : ' pr-4 sm:pr-0') : '');
  // CIV-5005 (critic: "How oftenWhen" on What Frequent Means): a column of words right after a right-aligned figure column
  // takes a gap on its left, since the figure column ends flush on its right from sm up. The names column (0) has its own.
  const afterFigure = (i: number) => (words(i) && i > 1 && !words(i - 1) ? ' sm:pl-4' : '');
  const cellPad = (i: number) => (end ? (i === 0 ? (fit ? ' max-sm:pr-3 sm:pr-6' : ' pr-6') : `${pageGap(i)}${words(i) ? afterFigure(i) : ` sm:pl-2 sm:text-right${grows ? ' lg:pl-6' : ''}`}`) : pad(i));
  // The right-aligned figure columns of a `page` table.
  const figure = (i: number) => end && i > 0 && !words(i);
  // Phones: the default fixed widths, whatever the columns ask for from sm up.
  const phoneWidths = columns.map((_, i) => (i > 0 ? FIXED_COLUMN_REM : pinFirst ? PAGE_NAME_COLUMN_REM : FIXED_FIRST_COLUMN_REM));
  // Once the table has been swiped, the times fade out beside the pinned column as they do at the right edge (ScrollX): cut off sharply, "24 min" read "4 min".
  const pin = (i: number) => (pinFirst && i === 0 ? ` sticky left-0 z-[1] bg-[var(--bg-app)] ${PINNED_FADE}` : '');
  // A linked row's highlight reaches a little past the text on both sides, as in card lists.
  const rowEdge = (i: number) => (rowHref || rowHover || rowCurrent ? (i === 0 ? ' pl-2' : '') + (i === columns.length - 1 ? ' pr-2' : '') : '');
  const totalRem = widths.reduce((a, b, i) => a + (columns[i].grow ? 0 : b), 0);
  // CIV-4891 (Ryan: "dont wanna have to scroll sideways here too"): from sm up, a table whose set widths don't fit its
  // box drops them and fits the box: figure columns as wide as their figures, the names and words columns wrap. Where
  // the set widths fit, nothing changes (columns still line up across tables). Phones keep their sideways scroll (CIV-973).
  const phone = useMediaQuery(PHONE_MEDIA_QUERY);
  const [boxPx, setBoxPx] = useState<number | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const box = tableRef.current?.parentElement;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const read = () => setBoxPx(box.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const remPx = typeof window === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const tight = fixed && !phone && boxPx != null && boxPx > 0 && boxPx < totalRem * remPx;
  // #1933 (Atlas-Internal; "same as the schedule" ran into the Bunching cell on Live's routes table): wherever the table lays out
  // at set widths, every cell wraps its text inside its own column, even a column that asks for one line, so no cell's text can
  // run into the next. Where the table lays out by content instead (a phone's fitted table, a growing column from lg up), one
  // line just widens the column, so it is kept there. A column that cuts its text short with "…" (`truncate`) already keeps it
  // inside the cell, so it keeps its one line too.
  // Whole class names, written out, so Tailwind finds them.
  const fixedAt = tight || !fixed ? null : fit ? 'sm' : grows ? 'max-lg' : 'all';
  const wrapInCell = fixedAt == null ? '' : { sm: ' sm:!whitespace-normal sm:break-words', 'max-lg': ' max-lg:!whitespace-normal max-lg:break-words', all: ' !whitespace-normal break-words' }[fixedAt];
  // A tight table's figure columns: as narrow as their content, never wrapping a figure; words columns wrap.
  const narrowCol = (i: number) => i > 0 && !words(i) && !columns[i].grow;
  const tightPad = (i: number) => (i === columns.length - 1 ? '' : ' pr-4') + (narrowCol(i) ? ' w-px' : ' break-words') + (end && narrowCol(i) ? ' text-right' : '');
  const padOf = (i: number) => (tight ? tightPad(i) : cellPad(i));
  return (
    <table
      ref={tableRef}
      data-fit={tight ? 'tight' : undefined}
      className={tight ? `${v.table} w-full table-auto` : fixed ? `${v.table} ${fit ? 'sm:table-fixed sm:min-w-[var(--table-min)]' : 'table-fixed'}${end && !fit ? ' max-sm:!w-[var(--table-w)] sm:min-w-[var(--table-min)]' : ''}${grows ? ' lg:!table-auto lg:!min-w-0' : ''}` : v.table}
      style={tight ? undefined : fit ? ({ width: '100%', '--table-min': `${totalRem}rem` } as CSSProperties) : end ? ({ width: '100%', '--table-w': `${phoneWidths.reduce((a, b) => a + b, 0)}rem`, '--table-min': `${totalRem}rem` } as CSSProperties) : fixed ? (fill ? { width: '100%', minWidth: `${totalRem}rem` } : { width: `${totalRem}rem` }) : undefined}
    >
      {caption && <caption className="sr-only">{caption}</caption>}
      {fixed && !tight && (
        <colgroup>
          {columns.map((col, i) => fit
            ? <col key={col.key} className={`${end ? (i > 0 ? 'sm:w-[var(--col-w)]' : 'sm:w-auto') : fill && i > 0 && col.width == null ? '' : 'sm:w-[var(--col-w)]'}${hide(i)}`} style={{ '--col-w': `${widths[i]}rem` } as CSSProperties} />
            : end
              ? <col key={col.key} className={`w-[var(--col-phone)] ${i > 0 ? 'sm:w-[var(--col-w)]' : 'sm:w-auto'}${grows ? (col.grow ? ' lg:!w-full' : i === 0 ? ' lg:!w-[var(--col-w)]' : ' lg:!w-auto') : ''}${hide(i)}`} style={{ '--col-phone': `${phoneWidths[i]}rem`, '--col-w': `${widths[i]}rem` } as CSSProperties} />
              : <col key={col.key} style={fill && i > 0 && col.width == null ? undefined : { width: `${widths[i]}rem` }} />)}
        </colgroup>
      )}
      <thead className={v.thead}>
        <tr className={v.headRow}>
          {columns.map((col, i) => (
            sortableCols.has(col.key) && onSort ? (
              <th key={col.key} scope="col" className={`${v.th}${pin(i)}${padOf(i)}${rowEdge(i)}${hide(i)}${end ? ' align-bottom' : ''}`} aria-sort={sort?.key === col.key ? (sort.reversed ? 'ascending' : 'descending') : 'none'}>
                {/* In a `page` table a figure column's header ends at the column's right edge and may wrap, so its arrow goes
                    before the words, in the line of text, and takes no room until the column is sorted. */}
                {figure(i) ? (
                  <button type="button" onClick={() => onSort(col.key)} onFocus={pinFirst && i > 0 ? clearOfPin : undefined} className="font-[inherit] hover:underline text-left sm:text-right">
                    {(() => {
                      const arrow = sort?.key === col.key && <span aria-hidden="true" className="mr-1 inline-block text-[0.7em] align-[0.1em]">{sort.reversed ? '▲' : '▼'}</span>;
                      if (typeof col.header !== 'string') return <>{arrow}{col.header}</>;
                      // The arrow stays on the line of the header's first word, even in a narrow column.
                      const [first, ...rest] = col.header.split(' ');
                      return <><span className="whitespace-nowrap">{arrow}{first}</span>{rest.length ? ` ${rest.join(' ')}` : ''}</>;
                    })()}
                  </button>
                ) : (
                <button type="button" onClick={() => onSort(col.key)} onFocus={pinFirst && i > 0 ? clearOfPin : undefined} className={`inline-flex items-center gap-1 font-[inherit] hover:underline${end ? ' text-left' : ''}`}>
                  {col.header}
                  {/* A self-sorting table keeps no room for the arrow until it sorts, so its headers stay as wide as before. */}
                  {(!self || sort?.key === col.key) && <span aria-hidden="true" className={`text-[0.7em] ${sort?.key === col.key ? '' : 'invisible'}`}>{sort?.key === col.key && sort.reversed ? '▲' : '▼'}</span>}
                </button>
                )}
              </th>
            ) : <th key={col.key} scope="col" className={`${v.th}${pin(i)}${padOf(i)}${rowEdge(i)}${hide(i)}${end ? ' align-bottom' : ''}`}>{col.header}</th>
          ))}
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {rows.map(row => {
          const detail = rowDetail?.(row);
          const groupLabel = rowGroupLabel?.(row);
          // CIV-5554 (Ryan on this card: "messy"): a group's name sits right on its figures (no
          // padding or row line between them); the gap and line fall between groups.
          const grouped = groupLabel != null && groupLabel !== false;
          return (
          <Fragment key={rowKey(row)}>
          {grouped && (
            <tr><th scope="colgroup" colSpan={columns.length} className={`${v.td} pb-0 font-bold text-[var(--text-primary)]`}>{groupLabel}</th></tr>
          )}
          <tr
            data-sort-key={String(rowKey(row))}
            className={`${v.row}${rowHref ? ` ${CURSOR_POINTER} ${ROW_HOVER}` : rowHover ? ` ${ROW_HOVER}` : ''}${rowCurrent?.(row) ? ` ${SELECTION_ROW}` : ''}${rowMuted?.(row) ? ' text-[var(--text-muted)]' : ''}`}
            aria-current={rowCurrent?.(row) ? 'true' : undefined}
            title={rowTitle?.(row)}
            onClick={rowHref ? e => openRow(e, rowHref(row), openPath) : undefined}
            onAuxClick={rowHref ? e => openRow(e, rowHref(row), openPath) : undefined}
          >
            {columns.map((col, i) => {
              const content = col.cell(row);
              // A tight table keeps a plain figure ("1,234", "Dec 9") on one line; drawn content (tags, pills) wraps
              // in its narrow column, as CIV-3190's two Live tags stack.
              const oneLine = tight && end && narrowCol(i) && (typeof content === 'string' || typeof content === 'number');
              const className = `${v.td}${pin(i)}${grouped ? ' pt-0' : ''}${padOf(i)}${rowEdge(i)}${hide(i)}${oneLine ? ' whitespace-nowrap' : ''}${fixed && i === 0 && !tight && fixedAt !== 'all' ? ' break-words' : ''}${alignTop ? ' align-top' : ''}${col.className ? ` ${col.className}` : ''}${/\btruncate\b/.test(col.className ?? '') ? '' : wrapInCell}`;
              return col.rowHeader
                ? <th key={col.key} scope="row" className={className}>{content}</th>
                : <td key={col.key} className={className}>{content}</td>;
            })}
          </tr>
          {detail != null && detail !== false && <tr className={v.row}><td colSpan={columns.length} className={v.td}>{detail}</td></tr>}
          </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
