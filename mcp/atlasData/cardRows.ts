import type { ShapeProperties } from '../../shared/cardTypes';

/** CIV-5339: the rows the route card draws: a row with a route id that is not a corridor (the card's own rows filter). */
export const cardRows = (rows: readonly ShapeProperties[]): ShapeProperties[] => rows.filter(p => p && p.routeId != null && !p.isCorridor);
