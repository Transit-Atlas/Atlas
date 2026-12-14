// CIV-5558 (Atlas-Internal#1728; raised before as #586 and #694). Ryan, 2026-12-14: "why when i hover over one of these do
// both get highlighted like this": Oakville 1 westbound, "to Highway 407 Carpool" and "from Church St. + Dunn St. (EB)" share a
// destination, and the plain row's hover (no pattern) lit both rows and both lines. Hovering one row lights only that row.
import { describe, expect, it } from 'vitest';
import { rowHover, rowIsHovered, sharedIsHovered, matchesHoveredBranch } from '../routeCardRowHelpers';
import type { ShapeProperties } from '../cardTypes';

const row = (headsign: string, routeVariant: string | null) => ({ dirId: 1, feature: { headsign, routeVariant } as ShapeProperties });

describe('a route card row hover lights only its own row (CIV-5558, #586)', () => {
  it('the plain row and the "from" row sharing its destination light only themselves', () => {
    const plain = row('Highway 407 Carpool', null), from = row('Highway 407 Carpool', 'from Church St. + Dunn St. (EB)');
    const hoverPlain = rowHover(1, plain.feature.headsign, plain.feature.routeVariant);
    const hoverFrom = rowHover(1, from.feature.headsign, from.feature.routeVariant);
    expect(rowIsHovered(hoverPlain, plain)).toBe(true);
    expect(rowIsHovered(hoverPlain, from)).toBe(false);
    expect(rowIsHovered(hoverFrom, from)).toBe(true);
    expect(rowIsHovered(hoverFrom, plain)).toBe(false);
  });

  it('#586: two same-destination rows with their own patterns light only themselves', () => {
    const a = row('Downtown', 'from North'), b = row('Downtown', 'from South');
    expect(rowIsHovered(rowHover(1, 'Downtown', 'from North'), b)).toBe(false);
    expect(rowIsHovered(rowHover(1, 'Downtown', 'from South'), a)).toBe(false);
  });

  it('a hover naming no pattern (map or chart) still matches every pattern to that destination', () => {
    expect(matchesHoveredBranch({ directionId: 1, headsign: 'Downtown' }, 'Downtown', 'from North')).toBe(true);
    expect(matchesHoveredBranch({ directionId: 1, headsign: 'Downtown' }, 'Downtown', null)).toBe(true);
  });

  it('a row hover never lights the Shared stretch row (#694)', () => {
    expect(sharedIsHovered(rowHover(1, 'Highway 407 Carpool', null), 1)).toBe(false);
  });
});
