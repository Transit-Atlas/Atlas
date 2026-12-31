/**
 * CIV-1959 B3 (#1620, #1086): the cards' branch readings, from the `pieceReadings` field (ATLAS_BRANCH_READINGS=1) behind
 * BRANCH_READINGS_ENABLED. Pure functions; the route card (routeCardRows) and the stop card (stopRoutes) call them.
 * The wording is the existing words: noNumberRowLabel (shared/noticeCopy.ts, CIV-1251) for a branch with no number, and
 * shared/headwayText.ts (the every-N-until words through periodEdgeText, CIV-1241); nothing here types a string.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { pieceAtStop, type PieceReadings, type PieceTreatment } from './pieceReadings';
import { copyPeriodEdge, type PeriodEdge } from './periodEdge';
import { samePace, type StopOffPace } from './stopEdges';
import { periodEdgeText } from './effectiveHeadway';
import type { RouteCardRowValue } from './routeCardRowValue';
import { noNumberRowLabel } from './noticeCopy';
import { estimatedOfEdge } from './routeEstimatedMinutes';

/** A direction's trunk and branch treatments in one period, or null when the card keeps today's rows (no data, no trunk reading, or no branch to show). */
export interface DirectionPieceTreatments {
  trunk: Extract<PieceTreatment, { t: 'reading' | 'tail' }>;
  branches: ReadonlyMap<number, PieceTreatment>;
  /** CIV-1959 #1636: the name of each branch no feature of its own stands for, by branch index: where it goes (`to`, the pipeline's terminus) or, for an origin leg, where it starts (`from`). */
  names: ReadonlyMap<number, { to?: string; from?: string }>;
}

const readingsOf = (features: readonly ShapeProperties[] | undefined): PieceReadings | undefined =>
  features?.find(f => f.pieceReadings != null)?.pieceReadings;

/** CIV-3777: the same, where the trunk may have no number (`limited`); the card reads only the branches from it. */
export interface AnyTrunkPieceTreatments extends Omit<DirectionPieceTreatments, 'trunk'> {
  trunk: PieceTreatment;
}

export function directionPieceTreatments(features: readonly ShapeProperties[] | undefined, period: TimePeriod): DirectionPieceTreatments | null {
  return pieceTreatments(features, period, false) as DirectionPieceTreatments | null;
}

/** CIV-3777: directionPieceTreatments, where the trunk may have no number. */
export function anyTrunkPieceTreatments(features: readonly ShapeProperties[] | undefined, period: TimePeriod): AnyTrunkPieceTreatments | null {
  return pieceTreatments(features, period, true);
}

function pieceTreatments(features: readonly ShapeProperties[] | undefined, period: TimePeriod, limitedTrunk: boolean): AnyTrunkPieceTreatments | null {
  if (period === 'all' || period === 'overnight') return null;
  const readings = readingsOf(features);
  if (!readings) return null;
  const key = period as PeriodKey;
  const trunk = readings.pieces.find(p => p.kind === 'trunk')?.periods[key];
  if (!trunk || (trunk.t === 'limited' && !limitedTrunk)) return null;
  const branches = new Map<number, PieceTreatment>();
  const names = new Map<number, { to?: string; from?: string }>();
  for (const p of readings.pieces) {
    const t = p.kind === 'branch' ? p.periods[key] : undefined;
    if (t) branches.set(p.index, t);
    if (t && (p.to || p.from)) names.set(p.index, { ...(p.to ? { to: p.to } : {}), ...(p.from ? { from: p.from } : {}) });
  }
  return branches.size > 0 ? { trunk, branches, names } : null;
}

/**
 * CIV-3802: the piece reading a row the agency named (stretchNamedRow, endSectionRows) stands for: the trunk's for the main row, the
 * branch's own for a tail row, in the period. Null on any other row, and where the data has none (the card keeps today's row).
 */
export function namedRowPiece(f: ShapeProperties, period: TimePeriod): PieceTreatment | null {
  if (f.stretchNamedRow !== true || period === 'all' || period === 'overnight') return null;
  const piece = f.pieceReadings?.pieces.find(p => (f.stretchRole === 'main' ? p.kind === 'trunk' : p.kind === 'branch' && p.index === (f.stretchIndex ?? 0)));
  return piece?.periods[period as PeriodKey] ?? null;
}

/** The words after "every N" for a tail: "every 30 min until 12:16 PM" (headwayPeriodShape, as every other part-period row). */
export function tailText(t: Extract<PieceTreatment, { t: 'tail' }>): string {
  return periodEdgeText(copyPeriodEdge(t));
}

/**
 * A branch row's value from its piece treatment, over the value the card would have read: a reading shows its own number (no
 * trunk-to-branch range, the trunk has its own line); a tail shows its spacing with when it stops or starts and takes its
 * full-window wait for colour; a piece with too few or uneven trips (rule D) reads as any row with no number does (noNumberRowLabel).
 */
export function branchRowValue(base: RouteCardRowValue, t: PieceTreatment, noNumberLabel: string): { value: RouteCardRowValue; limitedLabel?: string } {
  const own = { ...base, trunkHeadway: undefined, edgeText: undefined, estimated: undefined, rowNoRegular: false, dimmed: base.dimmed };
  if (t.t === 'limited') {
    return { value: { ...own, isLimited: true, headway: undefined, displayH: undefined, headwayLabel: undefined, shownHeadway: undefined, colorHeadway: null }, limitedLabel: noNumberLabel };
  }
  if (t.t === 'tail') {
    // #1825: the tail's words are its edge words, so a list reads their number (routeCardRange), never the full-window wait the
    // colour uses (TTC 52 Saturday evening: "every 20 min until 7:45 PM" made the list read 195).
    const text = tailText(t);
    return { value: { ...own, isLimited: false, headway: t.v, displayH: t.v, headwayLabel: text, edgeText: text, ...(estimatedOfEdge(t) ? { estimated: estimatedOfEdge(t) } : {}), shownHeadway: t.every, ...(t.then != null ? { shownThen: t.then } : {}), colorHeadway: t.v } };
  }
  return { value: { ...own, isLimited: false, headway: t.v, displayH: t.v, headwayLabel: undefined, shownHeadway: t.v, colorHeadway: t.v } };
}

/**
 * The stop card's words for a stop on a branch: the no-number words, a tail's spacing with when it stops, or the branch's
 * own reading as its row's number. Null for a stop on the trunk or on no piece, so those keep today's card.
 */
export function stopBranchReading(
  directionFeatures: readonly ShapeProperties[] | undefined,
  stopId: string,
  period: TimePeriod,
  offPace?: readonly StopOffPace[],
): { periodText?: string; rowHeadway?: number; /** The tail periodText is written from. */ edge?: PeriodEdge; /** CIV-7588: no number because the change of pace isn't this line's: the row counts its trips here. */ ownTrips?: true; /** CIV-7605: nor any other number, as its buses start late here. */ startsLate?: true; /** CIV-7588: the line's change of pace was left out here. */ leftOut?: true } | null {
  if (period === 'all' || period === 'overnight' || !directionFeatures) return null;
  const piece = pieceAtStop(directionFeatures.map(f => f.pieceReadings), stopId);
  if (!piece || piece.kind !== 'branch') return null;
  const own = piece.ownPath?.[period as PeriodKey], read = own === undefined ? piece.periods[period as PeriodKey] : own;
  if (!read) return null;
  // CIV-7588: a change of pace this line's own buses don't run at this stop is left out.
  const off = read.t === 'tail' ? offPace?.find(o => samePace(o, read)) : undefined;
  const t: PieceTreatment = off ? off.instead ?? { t: 'limited' } : read;
  if (t.t === 'limited') return { periodText: noNumberRowLabel({}), ...(off ? { ownTrips: true as const, leftOut: true as const } : {}), ...(off?.late ? { startsLate: true as const } : {}) };
  if (t.t === 'tail') return { periodText: tailText(t), edge: copyPeriodEdge(t), ...(off ? { leftOut: true as const } : {}) };
  return { rowHeadway: t.v, ...(off ? { leftOut: true as const } : {}) };
}
