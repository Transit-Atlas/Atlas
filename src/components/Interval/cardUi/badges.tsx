import React from 'react';
import { keepLastWord } from '../../../utils/keepLastWord';
import { LiveIcon } from '../../../apps/live/components/LiveIcon';
import { fmtHeadway } from '../../../../shared/format';
import { headwayToTierColor } from '../HeadwaySparkline';
import { getTierColor } from '../../../../shared/colors';
import { useColorMode } from '../../../hooks/useColorMode';
import { keepFiguresTogether, LIVE_DATA_AVAILABLE_LABEL } from '../../../../shared/noticeCopy';
import { badgeWords, type EstimatedTimes } from './estimatedTimes';

const SUFFIX_TONE = {
  dim: 'text-[var(--text-dim)]',
  negative: 'text-[var(--status-negative-text)]',
  positive: 'text-[var(--status-positive-text)]',
} as const;

/**
 * A part-period value ("every 20 min from 7:05 AM", "every 10 min, with a 45 min gap") may break before its limit: on a
 * narrow row the dot and "every 20 min" stay on the first line and "from 7:05 AM" goes under it, right-aligned, instead
 * of running past the card edge (#1128). Each part stays whole; a short value stays one line as before.
 */
function twoPartSplit(text: string | undefined): [string, string] | null {
  if (!text) return null;
  const comma = text.indexOf(', ');
  if (comma >= 0) return [text.slice(0, comma + 1), text.slice(comma + 2)];
  const limit = text.search(/ (from|until) /);
  return limit > 0 ? [text.slice(0, limit), text.slice(limit + 1)] : null;
}
/** Whether a value splits into two parts ("every 15 min," / "with one 32 min gap"; "every 60 min" / "until 5:05 PM"). */
export const twoPart = (text: string | undefined) => twoPartSplit(text) != null;

function TwoPartBadge({ dot, text, className, estimatedTimes }: { dot: React.ReactNode; text: string; className: string; estimatedTimes?: EstimatedTimes }) {
  const [first, second] = twoPartSplit(text) ?? [text, ''];
  return (
    <span className={`inline-flex flex-wrap justify-end gap-x-1 min-w-0 text-right ${className}`}>
      {/* #2029 (CIV-3527): the value breaks between its two parts first; a part still wider than the column ("every 6 min
          until 10:38 PM," beside "to Spadina Station") then wraps between its own words instead of running left over the
          destination, never leaving "PM," alone (keepLastWord). The dot sits in the first part's text, before "every". */}
      <span data-testid="two-part" className="min-w-0"><span className="inline-flex align-middle mr-1 -mt-px">{dot}</span>{badgeWords(first, estimatedTimes, keepLastWord)}</span>
      {' '}
      <span data-testid="two-part" className="min-w-0">{badgeWords(second, estimatedTimes, keepLastWord)}</span>
    </span>
  );
}

/**
 * CIV-1300: a two-part value as two lines in a route list's value column, both ending at the row's right edge like every
 * other value (Ryan, 2026-11-13), the dot beside the first line.
 */
function StackedBadge({ dot, text, estimatedTimes }: { dot: React.ReactNode; text: string; estimatedTimes?: EstimatedTimes }) {
  const [first, second] = twoPartSplit(text) ?? [text, ''];
  return (
    <span className="inline-flex flex-col items-end min-w-0 text-right">
      {/* #2029 (CIV-3527): where the column is narrower than a line ("every 8 min until 10:09 AM,"), the line wraps at a
          space inside the column instead of running left over the route's name, never leaving "AM," alone (keepLastWord).
          A line that fits stays on one line. */}
      {/* The dot sits in the text's own flow, so on a wrapped line it stays just before "every", on the first line, as on
          an unwrapped row, never centred in the gap beside the whole figure (CIV-3527 follow-up). */}
      <span data-testid="stacked-first-line"><span className="inline-flex align-middle mr-1 -mt-px" data-testid="stacked-dot">{dot}</span>{badgeWords(first, estimatedTimes, keepLastWord)}</span>
      {/* Read as one phrase ("every 9 min from 7:17 AM"); the space takes no room between the lines. */}
      {' '}
      <span>{badgeWords(second, estimatedTimes, keepLastWord)}</span>
    </span>
  );
}

export function HeadwayBadge({
  headway,
  colorHeadway,
  dotColor,
  label,
  live,
  suffix,
  suffixTone = 'dim',
  className = '',
  secondLine = false,
  lead,
  stacked = false,
  estimatedTimes = false,
}: {
  headway: number;
  colorHeadway?: number | null;
  /** A fixed dot colour in place of the headway tier's (the Night list's night shades, CIV-1329). */
  dotColor?: string;
  label?: string;
  live?: boolean;
  suffix?: string;
  /** Colour of the suffix: dim by default; negative (red) or positive (green) for a change, as History's snapshot rows show it. */
  suffixTone?: 'dim' | 'negative' | 'positive';
  className?: string;
  /** In a lighter second line of text (search suggestions): the dot and words take that line's own style. */
  secondLine?: boolean;
  /** With `secondLine`: what comes right before the dot and stays on its line (Compare's "·" before side B). */
  lead?: React.ReactNode;
  /**
   * A route list's value column (CIV-1300, Ryan): words in two parts ("every 15 min," "with one 32 min gap") always sit on
   * two lines, both right-aligned like the other rows' values, the dot beside the first, so the value keeps its column.
   */
  stacked?: boolean;
  /** CIV-6221: the stop's times are ones Atlas worked out: each clock time in the words reads "about" and carries the explanation. */
  estimatedTimes?: EstimatedTimes;
}) {
  const colorMode = useColorMode();
  const words = label ?? fmtHeadway(headway);
  const color = dotColor ?? headwayToTierColor(colorHeadway ?? headway, colorMode);
  if (secondLine) return <SecondLineBadge color={color} words={words} lead={lead} />;
  const dot = <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />;
  const base = 'font-black text-[var(--text-primary)] text-xs leading-snug';
  return (
    <span className={`inline-flex items-center gap-1 ${base} ${twoPart(words) ? 'min-w-0' : 'shrink-0'} ${className}`}>
      {live && <LiveIcon className="w-2.5 h-2.5 text-[var(--accent)] shrink-0" aria-label={LIVE_DATA_AVAILABLE_LABEL} />}
      {twoPart(words) ? (stacked ? <StackedBadge dot={dot} text={words} estimatedTimes={estimatedTimes} /> : <TwoPartBadge dot={dot} text={words} className={base} estimatedTimes={estimatedTimes} />) : <>{dot}<span className="whitespace-nowrap">{badgeWords(words, estimatedTimes)}</span></>}
      {suffix && <span className={`text-xs font-bold whitespace-nowrap ${SUFFIX_TONE[suffixTone]}`}>{suffix}</span>}
    </span>
  );
}

/**
 * A route with no regular frequency to show: the grey dot and a word ("limited", "Irregular"), styled like HeadwayBadge.
 * With no label it is the grey dot alone, kept one text line tall so it sits beside the row's first line.
 */
/** The tier dot and words inside a line of text that sets its own weight and colour (HeadwayBadge / LimitedBadge `secondLine`): every route search row's value, so its figures never break across lines (CIV-6954). */
function SecondLineBadge({ color, words, lead }: { color: string; words: string; lead?: React.ReactNode }) {
  const [, start, rest] = /^([^ ]*)(.*)$/s.exec(keepFiguresTogether(words))!;
  // The dot stays on the line its words start on: "● B every 30 min", never the dot alone at the end of the line above. So does what leads it (Compare's "·" before B).
  return <><span className="whitespace-nowrap">{lead}<span className="inline-block w-2 h-2 rounded-full shrink-0 mr-1 align-[1px]" style={{ background: color }} />{start}</span>{rest}</>;
}

export function LimitedBadge({ label, className = '', secondLine = false, lead, estimatedTimes = false }: { label?: string; className?: string; /** See HeadwayBadge. */ secondLine?: boolean; /** See HeadwayBadge. */ lead?: React.ReactNode; /** See HeadwayBadge. */ estimatedTimes?: EstimatedTimes }) {
  const colorMode = useColorMode();
  if (secondLine) return <SecondLineBadge color={getTierColor(null, colorMode)} words={label ?? ''} lead={lead} />;
  const dot = <span className="w-2 h-2 rounded-full shrink-0" style={{ background: getTierColor(null, colorMode) }} />;
  if (label && twoPart(label)) return <TwoPartBadge dot={dot} text={label} estimatedTimes={estimatedTimes} className={`text-xs font-black text-[var(--text-primary)] leading-snug ${className}`} />;
  // A several-word label ("Runs irregularly overnight") breaks between words, right-aligned, where the row is
  // too narrow, instead of running over the destination (TTC 25 northbound AM; the #1128 rule). It stays one line where it fits.
  if (label?.includes(' ')) {
    return (
      <span className={`inline-flex min-w-0 text-xs font-black text-[var(--text-primary)] leading-snug ${className}`.trim()}>
        <span className="min-w-0 text-right">
          <span className="inline-block w-2 h-2 rounded-full mr-1 align-middle" style={{ background: getTierColor(null, colorMode) }} />
          {label && badgeWords(label, estimatedTimes)}
        </span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-black text-[var(--text-primary)] leading-snug shrink-0 whitespace-nowrap ${label ? '' : 'min-h-[1lh]'} ${className}`.trim()}>
      {dot}
      {label && badgeWords(label, estimatedTimes)}
    </span>
  );
}
