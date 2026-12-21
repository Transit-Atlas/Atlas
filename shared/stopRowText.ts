import type { TimePeriod } from './cardTypes';
import { noNumberRowLabel } from './noticeCopy/routeLabels';

/**
 * CIV-6452: what a stop card row reads in place of a number, decided once for the card (StopRouteGroup) and for the dry-run
 * compare (scripts/audit/stopCardDiffs.ts), so a compare read matches the screen. A row with a period reading
 * (periodText) reads it; a row with no number for the period (CIV-3966) reads its trips and their hours, or "Irregular"
 * (CIV-3136) where it has no trips by hour. A row with a number reads only the number: its trip words are never shown
 * beside it, and a shared stretch's words go on the card's own "Shared stretch" line, not on the row.
 */
export function stopRowWords(row: { hw: number | null | undefined; periodText?: string | null; tripsText?: string | null; overnightCard?: boolean }, period: TimePeriod): { limited: boolean; label: string | undefined } {
  const noFigure = row.hw == null && !row.overnightCard && period !== 'all';
  const irregular = noNumberRowLabel({ nightView: false });
  const showsTrips = row.periodText == null && noFigure && row.tripsText != null && row.tripsText !== irregular;
  const limited = row.periodText != null || noFigure;
  return { limited, label: limited ? row.periodText ?? (showsTrips ? row.tripsText ?? undefined : irregular) : undefined };
}
