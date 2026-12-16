/**
 * CIV-5314: a wording change must not move the map. A part of the day can read "every 17 until 9:54 PM, then every 39" on the
 * card where it read a plain figure before; such an edge is marked `wordsOnly`. The steps that decide the map's filter and
 * colours by way of the card's own model (shared/steadyCardRows.ts) read the row through withoutWordsOnly, so they give
 * the answer they gave before the words existed.
 */
import type { ShapeProperties } from './cardTypes';
import { directionStretch, tailStretches } from './measuringStop';
import type { PeriodEdge } from './periodEdge';
import type { PieceReadings } from './pieceReadings';

type Edges = Partial<Record<string, PeriodEdge>> | undefined;

const EDGE_FIELDS = ['rowPeriodEdge', 'rowMeasuringStopEdge', 'rowSubstituteEdge', 'stretchPeriodEdge'] as const;

const marked = (edges: Edges): boolean => edges != null && Object.values(edges).some(e => e?.wordsOnly);
const settled = <E extends Edges>(edges: E): E =>
  (marked(edges) ? Object.fromEntries(Object.entries(edges!).filter(([, e]) => !e?.wordsOnly)) : edges) as E;

const stretchSettled = <S extends { edge?: Edges }>(s: S): S => (marked(s.edge) ? { ...s, edge: settled(s.edge) } : s);

function piecesSettled(r: PieceReadings): PieceReadings {
  return { ...r, pieces: r.pieces.map(piece => ({ ...piece,
    periods: Object.fromEntries(Object.entries(piece.periods).map(([k, t]) => [k, t?.t === 'tail' && t.wordsOnly && t.was ? t.was : t])) })) };
}

/** The same properties read without their words-only edges; the same object where it has none. */
export function withoutWordsOnly(p: ShapeProperties): ShapeProperties {
  const row = p as unknown as Record<string, unknown> & { pieceReadings?: PieceReadings };
  const fields = EDGE_FIELDS.filter(f => marked(row[f] as Edges));
  const main = directionStretch(p), tails = tailStretches(p);
  const metaMarked = marked(main?.edge) || tails.some(t => marked(t.edge));
  const piecesMarked = row.pieceReadings?.pieces.some(x => Object.values(x.periods).some(t => t?.t === 'tail' && t.wordsOnly)) ?? false;
  if (!fields.length && !metaMarked && !piecesMarked) return p;
  return {
    ...row,
    ...Object.fromEntries(fields.map(f => [f, settled(row[f] as Edges)])),
    ...(metaMarked ? { stretchMeta: { ...p.stretchMeta, main: main && stretchSettled(main), tails: tails.map(stretchSettled) } } : {}),
    ...(piecesMarked ? { pieceReadings: piecesSettled(row.pieceReadings!) } : {}),
  } as unknown as ShapeProperties;
}
