import { CARD_NOTICE } from '../../../styles';
import type { ReactNode } from 'react';
import Card from '../../../components/ui/Card';
import { PanelSection, usePanelSections } from './panelSections';

/**
 * CIV-2003: the week table's card, one source for every small figures table on Live's panels: the week comparison
 * (WeekTable), Studio's Right now and its planner cut-offs. A surface card holding a DataTable, with the classes its
 * columns use and the small footnotes under it, so the three never drift apart.
 */

/** The first column's header (what the rows cover, "510 · both directions"). */
export const FIGURE_SCOPE_HEAD = 'font-bold text-[var(--text-primary)]';
/** A figure column's header ("This week"); figures and their headers stay on one line (#1917: "1.4 / min" broke). */
export const FIGURE_HEAD = 'block text-right font-normal whitespace-nowrap text-[var(--text-dim)]';
/** CIV-5888: a figure column's header that may wrap at its spaces ("Service delivered"), for a table in a narrow card. */
export const FIGURE_HEAD_WRAP = 'block text-right font-normal text-[var(--text-dim)]';
/** The row-name column's header when it only names the rows ("Direction"). */
export const FIGURE_ROW_HEAD = 'font-normal text-[var(--text-dim)]';
/** A row's name (the row header cell). CIV-5993: it and its figures share one baseline, the name's first line where it wraps. */
export const FIGURE_ROW_LABEL = 'align-baseline font-bold text-[var(--text-muted)] whitespace-normal break-words';
/** The main figure, bold. */
export const FIGURE_MAIN = 'align-baseline text-right text-sm font-black tracking-tight whitespace-nowrap';
/** The figure it is compared with, muted. */
export const FIGURE_OTHER = 'align-baseline text-right text-sm whitespace-nowrap text-[var(--text-muted)]';
/**
 * CIV-5888 (#1840: "the Typical gap cells (\"22.4 min (scheduled 23 min)\") are cut off at the right edge"; Ryan, CIV-4891:
 * "dont wanna have to scroll sideways here too"): a figure with the one it is compared with on its own line under it,
 * muted, so a column holding both is as wide as the longer part, never both side by side on one unbreakable line.
 */
export function FigureWithCompared({ main, compared }: { main: ReactNode; compared?: ReactNode }) {
  return (
    <>
      <span className="block whitespace-nowrap">{main}</span>
      {compared != null && <span className={`block ${FIGURE_COMPARED}`}>{compared}</span>}
    </>
  );
}
/** The compared figure's line in FigureWithCompared: the muted figure style, a size smaller. */
export const FIGURE_COMPARED = 'whitespace-nowrap text-xs font-normal tracking-normal text-[var(--text-muted)]';
/** The app's notice style (CARD_NOTICE, as CardHelpNotice), so a card's footnotes and its notices read alike (Ryan, 2026-11-27:
 * "is this the same font we use elsewhere for these notices?"). */
const FOOTNOTE = `${CARD_NOTICE} leading-relaxed`;
const RULED = 'mt-1 border-t border-[var(--border-primary)] pt-1';

/** The card. `title` is a heading above the table, for a table whose first column is not its subject (Right now). */
export function FiguresCard({ label, title, action, end, children }: { label: string; title?: ReactNode; /** Under the title (SectionNotes), placed as Widget places it. */ action?: ReactNode; /** At the right end of the title's line (the time of day, CIV-3159), as Widget places it. */ end?: ReactNode; children: ReactNode }) {
  // CIV-2021: in Studio's route panel, a section of the panel headed by its label, with no box.
  if (usePanelSections()) return <PanelSection label={typeof title === 'string' ? title : label} aside={action} end={end}>{children}</PanelSection>;
  return (
    <Card as="section" tone="surface" aria-label={label} className="min-w-0 px-2.5 py-1.5">
      {(title || action) && (
        <div className="pt-0.5">
          {title && <h3 className="m-0 whitespace-nowrap text-sm font-bold text-[var(--text-primary)]">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </Card>
  );
}

/** One footnote line under the table; `ruled` puts the thin rule above it (the first footnote). */
export function FigureFootnote({ ruled = false, title, children }: { ruled?: boolean; title?: string; children: ReactNode }) {
  return <p className={`m-0 ${ruled ? RULED : 'mt-0.5'} ${FOOTNOTE}`} title={title}>{children}</p>;
}

/** Footnote lines as a list; `tone="secondary"` for facts about the figures rather than how they are worked out. */
export function FigureNotes({ lines, ruled = true, tone = 'dim' }: { lines: readonly string[]; ruled?: boolean; tone?: 'dim' | 'secondary' }) {
  const li = tone === 'dim' ? FOOTNOTE : 'text-xs leading-4 text-[var(--text-secondary)]';
  return (
    <ul className={`m-0 list-none p-0 text-pretty ${ruled ? RULED : 'mt-0.5'}`}>
      {lines.map(n => <li key={n} className={li}>{n}</li>)}
    </ul>
  );
}
