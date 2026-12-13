import type { HistoryCompareSides } from '../../context/HistoryMapOverlay';
import { HISTORY_OLDER_READING_NOTE } from '../../../shared/noticeCopy';
import { PILL_SURFACE } from '../../styles';
import { CompareSideSlot } from '../intervalView/intervalParts';
import { HistoryScrubber } from './HistoryScrubber';

/**
 * CIV-4921 (dev-only History Compare): one half of the split map's History controls: History's own scrubber for that
 * side's year and, when that side's year was read the older way and the other side's wasn't, the CIV-4851 note
 * (Editorial's wording later; the dev placeholder until then), since a compare across that line can show changes that
 * are only the reading.
 */
export function HistoryCompareSide({ side, sides }: { side: 'A' | 'B'; sides: HistoryCompareSides }) {
  const year = side === 'A' ? sides.yearA : sides.yearB;
  const setYear = side === 'A' ? sides.setYearA : sides.setYearB;
  const olderRead = side === 'A' ? sides.olderReadA : sides.olderReadB;
  return (
    <>
      {olderRead && HISTORY_OLDER_READING_NOTE && (
        <CompareSideSlot side={side}>
          <span data-history-compare-note={side} className={`${PILL_SURFACE} px-2.5 text-xs`}>{HISTORY_OLDER_READING_NOTE}</span>
        </CompareSideSlot>
      )}
      <HistoryScrubber availableYears={sides.availableYears} selectedYear={year} setSelectedYear={setYear} />
    </>
  );
}
