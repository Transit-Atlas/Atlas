// CIV-4883 / CIV-4884 (Ryan, 2026-12-11, "1": one evenness test everywhere): route-card rows (rowOwnTripsEven) and pieces
// (classifyPiecePeriod) use the full pooled evenness test (pooledListIsEven: the mean clause plus the 1.6x-value clause),
// the one copy stop lists use. A longest gap between 1.6x and 1.75x the spacing was even for rows and pieces and not for
// pooled lists (LA Metro 108 to Culver City TC, weekday PM peak: every 12 with a 21-minute gap).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyPiecePeriod } from '../pieces';
import { rowOwnTripsEven } from '../../shared/rowTrips';
import { POOLED_MAX_GAP_TYPICAL_RATIO } from '../../shared/combinedService';
import type { ShapeProperties } from '../../shared/cardTypes';

const ROOT = join(__dirname, '..', '..');
const row = (headway: number, maxGap: number) => ({
  headwayByPeriod: { pmPeak: headway }, maxGapByPeriod: { pmPeak: maxGap }, departuresByHour: { '15': 4, '16': 4, '17': 4, '18': 4 },
}) as unknown as ShapeProperties;

describe('one evenness test for rows and pieces (CIV-4883, CIV-4884)', () => {
  it('a row every 12 with a 21-minute gap (1.75x) is not even; one with a 19 (under 1.6x) still is', () => {
    expect(21).toBeGreaterThan(POOLED_MAX_GAP_TYPICAL_RATIO * 12);
    expect(rowOwnTripsEven(row(12, 21), 'pmPeak')).toBe(false);
    expect(rowOwnTripsEven(row(12, 19), 'pmPeak')).toBe(true);
  });

  it('a piece every 12 with one 21-minute gap reads limited; evenly every 12 it reads a number', () => {
    // PM peak 15:00-19:00 (900-1140), every 12 from 15:00 with one gap of 21.
    const even = Array.from({ length: 20 }, (_, i) => 900 + 12 * i);
    expect(classifyPiecePeriod(even, 900, 1140)?.t).toBe('reading');
    const gapped = [...even.slice(0, 10), ...even.slice(10).map(t => t + 9)];
    expect(classifyPiecePeriod(gapped, 900, 1140)?.t).toBe('limited');
  });

  it('rows and pieces call the shared pooled test, never their own copy (guard)', () => {
    const rows = readFileSync(join(ROOT, 'shared/rowTrips.ts'), 'utf8');
    const pieces = readFileSync(join(ROOT, 'pipeline/pieces.ts'), 'utf8');
    const own = rows.slice(rows.indexOf('export function rowOwnTripsEven'), rows.indexOf('export function rowOwnTreatment'));
    expect(own).toContain('pooledListIsEven(gap, hw, hw)');
    const classify = pieces.slice(pieces.indexOf('export function classifyPiecePeriod'), pieces.indexOf('export function isRegularPieceInPeriod'));
    expect(classify).toContain('pooledListIsEven(inner, mean, every)');
    for (const src of [own, classify]) expect(src).not.toMatch(/\b1\.(6|75)\b|POOLED_MAX_GAP_(TYPICAL_)?RATIO/);
  });
});
