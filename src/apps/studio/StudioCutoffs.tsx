import type { ReactNode } from 'react';
import { FIGURE_HEAD, FIGURE_MAIN, FIGURE_OTHER, FIGURE_ROW_LABEL, FIGURE_SCOPE_HEAD, FigureNotes, FiguresCard } from '../live/components/FiguresCard';
import DataTable from '../../components/ui/DataTable';
import Pill from '../../components/ui/Pill';
import { PickerSection } from '../../components/Interval/pickers';
import ArrowLink from '../../components/ui/ArrowLink';
import { PAGE_NAMES } from '../../../shared/pageNames';
import { LAST_WEEK_COLUMN, THIS_WEEK_COLUMN } from '../../../shared/noticeCopy';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { percentText } from '../../../shared/numberText';
import { weekForBand, type DashboardBand, type LiveV3 } from '../../../shared/liveDashboard';
import { DEFAULT_CUTOFFS, figuresAtCutoffs, type CustomFigure, type Cutoffs } from '../../../shared/liveCutoffs';
import { STUDIO_CUTOFFS_PENDING } from '../../../shared/noticeCopy';
import { STUDIO_SETTINGS_TEXT as S } from '../../../shared/liveWording';

/**
 * Planners' own cut-offs in Studio's Live app (CIV-1886, the Studio half of CIV-1869): a Studio section in the main app's Settings menu (CIV-2006; its rows in Ryan's approved words, STUDIO_SETTINGS_TEXT)
 * and, in a picked route's card, the week's figures at those cut-offs beside the standard week table. The calculation is
 * the MCP's own (shared/liveCutoffs.ts figuresAtCutoffs); rankings and the standard figures stay on the standard cut-offs.
 */

/** The cut-offs a planner has set: only the ones they changed. Kept while Studio is open, across routes. */
export type SetCutoffs = Partial<Cutoffs>;

/** The choices in the chip's dropdown (settled by the manager, 2026-11-18). Each sits on the steps the counts are kept in. */
export const STUDIO_CUTOFF_PRESETS: Record<keyof Cutoffs, readonly number[]> = {
  lateAfterMin: [1, 2, 3, 4, 5, 5.5, 7, 10],
  earlyBeforeMin: [0.5, 1, 1.5, 2, 3],
  bunchedWithinMin: [1, 1.5, 2, 3, 4, 5],
  gappedFactor: [1.5, 2, 2.5, 3],
};
const ORDER: ReadonlyArray<keyof Cutoffs> = ['lateAfterMin', 'earlyBeforeMin', 'bunchedWithinMin', 'gappedFactor'];
const FIGURE_KEY = { lateAfterMin: 'late', earlyBeforeMin: 'early', bunchedWithinMin: 'bunched', gappedFactor: 'gapped' } as const;

/** The card's wording lives in shared/noticeCopy (CIV-4779). */
const W = STUDIO_CUTOFFS_PENDING;

/** A choice as its number alone, in the cut-offs' own half steps ("5½", "1½"); the row's unit follows the numbers. */
const settingNumber = (v: number): string => { const w = Math.floor(v); return v - w === 0.5 ? `${w || ''}½` : String(v); };

const isSet = (set: SetCutoffs) => ORDER.some(k => set[k] != null);

/**
 * CIV-2006 (Ryan chose the main app's Settings menu): the cut-offs' section in Studio's Settings, four rows of choices
 * and a way back to the standard. `active` fills the gear's dot while any cut-off is set.
 */
export function cutoffsSection(set: SetCutoffs, onChange: (next: SetCutoffs) => void): { title: string; content: ReactNode; active: boolean } {
  const content = (
    <div className="flex flex-col gap-3">
      {ORDER.map(k => {
        const current = set[k] ?? DEFAULT_CUTOFFS[k];
        return (
          // The main map's Settings rows (PickerSection over segment pills, CIV-1925 phase 3), not a look of Studio's own.
          <div key={k} role="group" aria-label={S.rows[k]}>
            <PickerSection title={S.rows[k]}>
              {/* Ryan's approved rows (CIV-1893, "Sure for now"): numbers in a row, the unit once after them, the standard in bold. */}
              <div className="flex flex-wrap items-center gap-1">
                {STUDIO_CUTOFF_PRESETS[k].map(v => (
                  <Pill key={v} size="segment" selected={v === current}
                    onClick={() => onChange({ ...set, [k]: v === DEFAULT_CUTOFFS[k] ? undefined : v })}>
                    <span className={v === DEFAULT_CUTOFFS[k] ? 'font-black' : undefined}>{settingNumber(v)}</span>
                  </Pill>
                ))}
                <span className="ml-1 text-xs text-[var(--text-muted)]">{S.units[k]}</span>
              </div>
            </PickerSection>
          </div>
        );
      })}
      {isSet(set) && <ArrowLink as="button" tone="inline" size="xs" onClick={() => onChange({})}>{W.reset}</ArrowLink>}
    </div>
  );
  return { title: PAGE_NAMES.studio, content, active: isSet(set) };
}

interface Row { key: keyof Cutoffs; label: string; now: CustomFigure | undefined; last: CustomFigure | undefined }

/** The week's figures at the set cut-offs, for a picked route's card: nothing while every cut-off is the standard. */
export function CutoffFigures({ v3, band, set }: { v3: LiveV3; band: DashboardBand; set: SetCutoffs }) {
  const custom = ORDER.filter(k => set[k] != null);
  const week = weekForBand(v3.weekly, band);
  if (!custom.length || !week) return null;
  const cut: Cutoffs = { ...DEFAULT_CUTOFFS, ...Object.fromEntries(custom.map(k => [k, set[k]])) };
  const now = figuresAtCutoffs(week.thisWeek.cutoffCounts, cut, custom);
  const last = figuresAtCutoffs(week.lastWeek.cutoffCounts, cut, custom);
  const rows: Row[] = custom.map(k => ({ key: k, label: W.figure(k, cut[k]), now: now[FIGURE_KEY[k]], last: last[FIGURE_KEY[k]] }));
  const value = (f: CustomFigure | undefined) => (f?.share != null ? percentText(f.share) : MISSING_VALUE);
  const noCounts = rows.some(r => r.now?.note);
  const notes = [W.standardNote, ...(set.bunchedWithinMin != null || set.gappedFactor != null ? [W.bothNote] : []), ...(noCounts ? [W.noCounts] : [])];
  return (
    <FiguresCard label={W.title}>
      <DataTable
        caption={W.title}
        rows={rows}
        rowKey={r => r.key}
        columns={[
          { key: 'measure', header: <span className={FIGURE_SCOPE_HEAD}>{W.title}</span>, rowHeader: true, className: FIGURE_ROW_LABEL, cell: r => r.label },
          { key: 'now', header: <span className={FIGURE_HEAD}>{THIS_WEEK_COLUMN}</span>, className: FIGURE_MAIN, cell: r => value(r.now) },
          { key: 'last', header: <span className={FIGURE_HEAD}>{LAST_WEEK_COLUMN}</span>, className: FIGURE_OTHER, cell: r => value(r.last) },
        ]}
      />
      <FigureNotes lines={notes} />
    </FiguresCard>
  );
}
