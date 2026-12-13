import { originVariantText } from './nameCase';
import type { ShapeProperties } from './cardTypes';

type RowLike = Pick<ShapeProperties, 'headsign' | 'routeVariant' | 'stopOrder'>;

const FROM_VARIANT_RE = /^from\s+\S/i;

/** True when every row of one direction starts at the same first stop (one row counts as true). */
export function rowsShareOrigin(rows: RowLike[]): boolean {
  if (rows.length <= 1) return true;
  const first = rows[0].stopOrder?.[0];
  return first != null && rows.every(row => row.stopOrder?.[0] === first);
}

/**
 * CIV-5285 (Atlas-Internal#1644): every first stop a direction's rows start at, once each, in row order. One stop is the
 * direction's own start; more than one means its trips start at different stops (GO Barrie southbound: Allandale
 * Waterfront, Aurora and Bradford), read by the same rule rowsShareOrigin gives the card's "from A" labels.
 */
export function directionOrigins(rows: RowLike[]): string[] {
  return [...new Set(rows.map(row => row.stopOrder?.[0]).filter((s): s is string => !!s))];
}

/**
 * A direction row's label with its origin, by Ryan's rule (2026-10-20): within one
 * direction, rows that all begin at the same stop read "to B via C" with no "from";
 * rows that begin at different stops read "from A to B via C", in plain words with
 * no separator. Only an origin the data names ("from A" route variant) is shown; a
 * row without one keeps its plain label. Other route variants keep the earlier
 * "variant · label" form when two rows share a destination.
 */
const destinationKey = (row: RowLike) => (row.headsign ?? '').trim().toLowerCase();

/** True when another row of the direction goes to the same place with no origin of its own, so it reads "to B". */
function destinationSaidElsewhere(label: string, row: RowLike, directionRows: RowLike[]): boolean {
  if (/\svia\s/i.test(label) || !destinationKey(row)) return false;
  return directionRows.some(other => other !== row && destinationKey(other) === destinationKey(row)
    && !(other.routeVariant?.trim() && FROM_VARIANT_RE.test(originVariantText(other.routeVariant))));
}

/**
 * CIV-3805 (#2106, GO Lakeshore West eastbound): the origin alone ("from West Harbour GO") for a row that would read
 * "from A to B" where another row of the direction reads "to B". The card uses it only where the row directly above
 * names B (shortenUnderSameDestination), so the destination isn't said twice and the reading fits beside it. Null otherwise.
 */
export function originOnlyLabel(label: string, row: RowLike, directionRows: RowLike[]): string | null {
  const variant = row.routeVariant?.trim() ? originVariantText(row.routeVariant) : undefined;
  if (!variant || !FROM_VARIANT_RE.test(variant) || !label || !/^to\s/i.test(label) || rowsShareOrigin(directionRows)) return null;
  return destinationSaidElsewhere(label, row, directionRows) ? variant : null;
}

export function rowLabelWithOrigin(label: string, row: RowLike, directionRows: RowLike[]): string {
  const variant = row.routeVariant?.trim() ? originVariantText(row.routeVariant) : undefined;
  if (variant && FROM_VARIANT_RE.test(variant)) {
    if (rowsShareOrigin(directionRows)) return label || variant;
    if (!label) return variant;
    if (!/^to\s/i.test(label)) return `${variant} · ${label}`;
    return `${variant} ${label}`;
  }
  const headsignKey = (row.headsign ?? '').trim().toLowerCase();
  const sameDestinationCount = directionRows.filter(d => (d.headsign ?? '').trim().toLowerCase() === headsignKey).length;
  return sameDestinationCount > 1 && variant ? `${variant} · ${label}` : label;
}
