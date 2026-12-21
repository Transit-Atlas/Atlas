import type * as maplibregl from 'maplibre-gl';

/** The map's one dash pattern for route lines, in line widths (a page's earlier schedule, History's straight-line years). */
export const DASHED_LINE: [number, number] = [1.5, 1.5];

/**
 * CIV-6429 (Ryan, 2026-12-20, picked 1): a line layer's dash, where `dashed` holds: History's years drawn as straight
 * stop-to-stop lines (no published shape). Butt caps where dashed, since round caps would fill the gaps.
 */
export function dashedWhere(dashed: unknown): { paint: { 'line-dasharray': maplibregl.ExpressionSpecification }; cap: maplibregl.ExpressionSpecification } {
  return {
    paint: { 'line-dasharray': ['case', dashed as maplibregl.ExpressionSpecification, ['literal', DASHED_LINE], ['literal', [1, 0]]] as maplibregl.ExpressionSpecification },
    cap: ['case', dashed as maplibregl.ExpressionSpecification, 'butt', 'round'] as maplibregl.ExpressionSpecification,
  };
}
