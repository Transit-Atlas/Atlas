import type { PeriodKey } from './config';
import type { PieceTreatment } from './pieceReadings';
import type { ShapeProperties } from './cardTypes';
import { routeFilterColourHeadway } from './routeHeadwayFilter';
import { decodeStopRuns } from './stopRuns';

/**
 * The one figure each part of a drawn line takes on the map in a period (its shared stretch, or a branch), for the
 * unfiltered map (src/utils/sectionColours.ts) and the filtered one (frequencySegments.ts) alike (CIV-6917).
 */
export interface PartFigures {
  /** The line's one piece in the period; undefined where it runs none, or more than one. */
  onePiece: PieceTreatment | undefined;
  /** The reading of the part the stop is on, "limited" included; undefined where it is on none. */
  readingAt: (stopId: string) => PieceTreatment | undefined;
  /** That reading's number; null where the part has none, so the caller's own rule for such a stop applies. */
  figureAt: (stopId: string) => number | null;
}

/**
 * CIV-2994: a direction that is one piece (pieceReadings: a trunk and no branch) reads as that piece at every stop. Read per
 * period: a direction whose other pieces run no trip in this period is one piece in it (OC Transpo 60 midday: its branch runs
 * only at other times, so the whole-day piece count of 2 left 2 stops infrequent beside 29 at the piece's every 30).
 * CIV-3255 (#1847, Ryan, 2026-11-28, "1": "Yes, each part is one colour, from its own figure"): with more than one piece (a trunk
 * and branches), a trunk stop (trunkStopMask) reads as the trunk and a stop of the row's own branch (the piece whose stops this
 * row carries) as that branch. Spokane 20 weekday midday toward SFCC: Government Way read 15 and 16 stop by stop; it reads the
 * trunk's 16. The mask follows the row's own stops (`ownStopOrder`), so a row drawn along its full line (fullLineProps) matches
 * trunk stops by id, not by place in the line.
 * CIV-6022 (#1861): a one-piece direction whose steady service starts or stops partway through the period (a `tail` reading) is
 * never slower than the line under it, whose figure is the filter's: Spokane 1 eastbound, weekday AM peak, was amber at its
 * full-window 18 over a green line and card. A wait the filter counts is in that figure, so it still shows (Spokane 28, no bus
 * before 6:42 AM, stays at 60); a direction faster than its line keeps its own colour.
 */
export function partFigures(p: ShapeProperties, period: PeriodKey, ownStopOrder: readonly string[] | undefined = p.stopOrder): PartFigures {
  const active = (p.pieceReadings?.pieces ?? []).filter(piece => piece.periods?.[period] != null);
  if (active.length <= 1) {
    const onePiece = active[0]?.periods?.[period];
    const lineFigure = onePiece?.t === 'tail' ? routeFilterColourHeadway(p, period) ?? p.directionFilterHeadwayByPeriod?.[period] : null;
    const figure = !onePiece || onePiece.t === 'limited' ? null : lineFigure != null ? Math.min(onePiece.v, lineFigure) : onePiece.v;
    return { onePiece, readingAt: () => onePiece, figureAt: () => figure };
  }
  const mask = decodeStopRuns(p.trunkStopMask);
  const trunkStops = new Set((ownStopOrder ?? []).filter((_, i) => mask[i] === 1));
  const trunk = active.find(piece => piece.kind === 'trunk');
  const ownBranch = active.find(piece => piece.kind === 'branch' && piece.stops?.length);
  const readingAt = (stopId: string) => (trunkStops.has(stopId) ? trunk : ownBranch?.stops?.includes(stopId) ? ownBranch : undefined)?.periods?.[period];
  return {
    onePiece: undefined,
    readingAt,
    figureAt: stopId => {
      const reading = readingAt(stopId);
      return reading && reading.t !== 'limited' ? reading.v : null;
    },
  };
}
