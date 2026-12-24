import { useState } from 'react';
import ArrowLink from '../../../components/ui/ArrowLink';
import DataTable from '../../../components/ui/DataTable';
import { MISSING_VALUE } from '../../../../shared/missingValue';
import { usePanelSectionHeadings } from './panelSections';
import { bunchingIsSplit, type Kpi } from '../../../utils/liveKpi';
import { WEEK_COMPARE_TITLE, bunchingSplitNote, OPEN_ABOUT_LIVE_EVENT, OPEN_LATE_LIMIT_EVENT } from '../../../../shared/liveWording';
import { LIVE_FEW_MEASUREMENTS, MEASURES_COLUMN_LABEL, THIS_WEEK_COLUMN, LAST_WEEK_COLUMN, LEARN_MORE_LABEL } from '../../../../shared/noticeCopy';
import { countText } from '../../../../shared/numberText';
import { CardHelpNotice } from '../../../components/Interval/cardUi';
import { LIVE_MIN_SAMPLE } from '../../../../shared/rules/live';
import SectionNotes from './SectionNotes';
import { FIGURE_HEAD, FIGURE_MAIN, FIGURE_OTHER, FIGURE_ROW_HEAD, FIGURE_ROW_LABEL, FIGURE_SCOPE_HEAD, FigureFootnote, FigureNotes, FiguresCard } from './FiguresCard';
import { TONE_TEXT } from '../LiveDashboardView';

const MIN_N = LIVE_MIN_SAMPLE;

/**
 * The week's figures as a small aligned table: the measure, this week, last week (numbers right-aligned). The small arrow
 * sits beside this week's value, coloured by the same tone as the tiles, and only where the rounded values differ; where
 * they match, the row says nothing extra (its hover text says "same as last week"). The short math lines are notes under
 * the table. One component for any surface that wants it; the planner's left panel uses it today.
 */
export function WeekTable({ tiles, notes: givenNotes, caption, captionTitle, scope, period, excluding, excludingTitle, aboutLive, lead, onLeadLearnMore, label, lateNote, noteBehindLink = false, narrow = false }: {
  tiles: Kpi[];
  /** The lines that explain how the figures are worked out, in order, under the table. */
  notes?: readonly string[];
  caption?: string | null;
  /** Hover text for the caption (the full rule behind it). */
  captionTitle?: string;
  /** What the figures cover, in the first column's header ("TTC"). */
  scope?: string;
  /** The time of day, at the right end of the title's line (Studio's route panel, CIV-3159), as Late departures by hour places it. */
  period?: string;
  /** The days left out, as one note directly under the table ("Excluding Oct 11 this week, Oct 4 last week"), with its hover reason. */
  excluding?: string | null;
  excludingTitle?: string;
  /** Studio: a Bunching row with two figures gets its short definition and a Learn more link to the About panel's Live part. */
  aboutLive?: boolean;
  /** A line under the table about what it can show (CIV-2021: a held route's line, read where the figures are). */
  lead?: string | null;
  /** CIV-3478: the held line has a Learn more link (a diversion's explainer); it fires this. */
  onLeadLearnMore?: () => void;
  /** A short line over the table saying what its figures are (CIV-2021: Studio's route panel, recorded past service). */
  label?: string;
  /** CIV-2222 line B (N133): the agency publishes no on-time window; the note says which limit Late uses, with Learn more (E11). */
  lateNote?: string | null;
  /** CIV-5473: the note (what counts as late, the days left out) opens from a Learn more link under the table. */
  noteBehindLink?: boolean;
  /**
   * A card as narrow as the search bar (Studio): smaller figures and gaps, so a measure and its two figures fit one line and no
   * value is cut at the card's edge (CIV-5554). CIV-5993 (Ryan: "these numbers dont look alighned properly height wise"): the
   * figures always sit on their measure's own line, level with its first line where a long name wraps.
   */
  narrow?: boolean;
}) {
  // CIV-2021: the section label and row-head style in Studio's route panel; CIV-3098: not where the panel keeps its titles.
  const sections = usePanelSectionHeadings();
  const [noteOpen, setNoteOpen] = useState(false);
  // A Bunching row with two figures says what each is, under the table (Ryan: numbers are explained, never decoded).
  const split = tiles.some(bunchingIsSplit);
  const notes = split && !aboutLive ? [...(givenNotes ?? []), bunchingSplitNote()] : givenNotes;
  // CIV-5471 (Ryan: "This could be condensed too"): measures that read the same both weeks fold into one line; the rows that changed
  // keep the table's layout (Editorial, TEXT.md "This week vs. last"). A measure with no last-week figure stays a row.
  // CIV-5554 (Ryan, on the network card: "4 different notices"): every measure is a row again, Late and Service delivered
  // included, so the figures read as a table, not a sentence ("Same as last week: …"); supersedes CIV-5471's fold.
  const changed = tiles;
  const size = narrow ? '!text-xs' : '';
  // Five fixed rows in a sidebar card have nothing to sort, and a plain head ends level with its figures' right edge.
  const sortable = narrow ? false : undefined;
  return (
    <FiguresCard label={WEEK_COMPARE_TITLE} title={sections ? WEEK_COMPARE_TITLE : undefined} end={period}
      // The scope and the days left out under the title, as on the late-by-hour chart (SectionNotes), not in the table's head.
      action={scope || excluding ? <SectionNotes scope={scope} excluding={excluding ? <span>{excludingTitle ?? excluding}</span> : null} /> : undefined}>
      {label && <FigureNotes lines={[label]} ruled={false} tone="secondary" />}
      {changed.length > 0 && <DataTable
        caption={WEEK_COMPARE_TITLE}
        rows={changed}
        rowKey={k => k.key}
        smallGaps={narrow}
        rowTitle={k => `${k.sub}. ${countText(k.n)} ${k.unit} this week${k.nLastWeek != null ? `, ${countText(k.nLastWeek)} last week` : ''}${k.delta ? `. ${k.delta.spoken}` : ''}${k.n < MIN_N ? `. ${LIVE_FEW_MEASUREMENTS}` : ''}`}
        columns={[
          { key: 'measure', sortable, header: <span className={sections ? FIGURE_ROW_HEAD : FIGURE_SCOPE_HEAD}><span className="sr-only">{MEASURES_COLUMN_LABEL}</span></span>, rowHeader: true, className: FIGURE_ROW_LABEL, cell: k => <span className={k.n < MIN_N ? 'opacity-60' : ''}>{k.label}</span> },
          // Ryan, 2026-11-27, picked 1: last week, then this week at the right (left to right in time), its arrow beside it.
          { key: 'last', sortable, header: <span className={FIGURE_HEAD}>{LAST_WEEK_COLUMN}</span>, className: `${FIGURE_OTHER} ${size}`, cell: k => <span className={k.n < MIN_N ? 'opacity-60' : ''}>{k.delta ? k.lastWeekText ?? MISSING_VALUE : MISSING_VALUE}</span> },
          { key: 'now', sortable, header: <span className={FIGURE_HEAD}>{THIS_WEEK_COLUMN}</span>, className: `${FIGURE_MAIN} ${size}`, cell: k => (
            <span className={k.n < MIN_N ? 'opacity-60' : ''}>
              {k.delta && k.delta.arrow !== 'none' && <span aria-hidden="true" data-tone={k.delta.tone} className={`mr-1 text-2xs font-bold ${TONE_TEXT[k.delta.tone]}`}>{k.delta.arrow === 'up' ? '▲' : '▼'}</span>}
              {k.value}
            </span>
          ) },
        ]}
      />}
      {/* CIV-2021: a held route's line under the rows it explains, in the card notices' small grey style. */}
      {lead && (onLeadLearnMore
        ? <CardHelpNotice message={lead} actionLabel={LEARN_MORE_LABEL} onLearnMore={onLeadLearnMore} className="m-0 mt-1 border-t border-[var(--border-primary)] pt-1" />
        : <FigureNotes lines={[lead]} tone="secondary" />)}
      {/* The footnote: how the figures are worked out, kept visible but small and light (Live rule: math explanations stay visible). */}
      {notes && notes.length > 0 && <FigureNotes lines={notes} />}
      {caption && <FigureFootnote ruled={!notes?.length} title={captionTitle}>{caption}</FigureFootnote>}
      {/* Studio's opens About at its Live part, where Late, Bunching and the greys are all explained (CIV-1960); elsewhere, Late's own page. */}
      {lateNote && noteBehindLink && !noteOpen && tiles.some(k => k.key === 'late') && (
        <p className="m-0 mt-2"><ArrowLink as="button" tone="inline" size="xs" onClick={() => setNoteOpen(true)} aria-expanded={false}>{LEARN_MORE_LABEL}</ArrowLink></p>
      )}
      {lateNote && (!noteBehindLink || noteOpen) && tiles.some(k => k.key === 'late') && (
        <CardHelpNotice message={lateNote} actionLabel={LEARN_MORE_LABEL} onLearnMore={() => window.dispatchEvent(new Event(aboutLive ? OPEN_ABOUT_LIVE_EVENT : OPEN_LATE_LIMIT_EVENT))}
          className={`m-0 ${notes?.length || caption ? 'mt-0.5' : 'mt-1 border-t border-[var(--border-primary)] pt-1'}`} />
      )}
      {/* CIV-5473: Bunching's definition is behind Learn more and in the glossary, not under the table. */}
    </FiguresCard>
  );
}
