// CIV-5564: hovering Oakville 1's "from Church St. + Dunn St. (EB)" row bolded no map line. The row is a branch piece the card
// names from its pieces, with no map line of its own; the map now lights the direction's line its trips ride.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hoveredLineMatch } from '../hoveredLineMatch';

const props = (headsign: string, routeVariant: string | null) => ({ directionId: 1, headsign, routeVariant });
/** Evaluates hoveredLineMatch's tests against one map feature's properties (only the expression forms it builds). */
function matches(parts: unknown[], p: ReturnType<typeof props>): boolean {
  return parts.every(part => {
    const [op, get, value] = part as [string, unknown[], unknown];
    const key = (get[0] === 'coalesce' ? (get[1] as unknown[])[1] : get[1]) as keyof typeof p;
    const got = get[0] === 'coalesce' ? (p[key] ?? '') : p[key];
    return op === 'in' ? ((value as unknown[])[1] as unknown[]).includes(got) : got === value;
  });
}

describe('the hovered row lights the map line it rides (CIV-5564)', () => {
  const mainLine = props('Highway 407 Carpool', null);
  it('a piece row with no line of its own lights the line its trips ride', () => {
    const hover = { directionId: 1, headsign: 'Highway 407 Carpool', routeVariant: 'from Church St. + Dunn St. (EB)', mapLine: { headsign: 'Highway 407 Carpool', routeVariant: '' } };
    expect(matches(hoveredLineMatch(hover), mainLine)).toBe(true);
  });
  it('a row with its own line still lights only that line (CIV-5558)', () => {
    const fromLine = props('Highway 407 Carpool', 'from Church St. + Dunn St. (EB)');
    expect(matches(hoveredLineMatch({ directionId: 1, headsign: 'Highway 407 Carpool', routeVariant: '' }), mainLine)).toBe(true);
    expect(matches(hoveredLineMatch({ directionId: 1, headsign: 'Highway 407 Carpool', routeVariant: '' }), fromLine)).toBe(false);
    expect(matches(hoveredLineMatch({ directionId: 1, headsign: 'Highway 407 Carpool', routeVariant: 'from Church St. + Dunn St. (EB)' }), fromLine)).toBe(true);
  });
  it('the card names the ridden line on every piece row it builds, and the map reads it through hoveredLineMatch', () => {
    expect(readFileSync('shared/routeCardModel.ts', 'utf8')).toMatch(/mapLine: \{ headsign: mainFeature\.headsign \?\? '', routeVariant: mainFeature\.routeVariant \?\? '' \}/);
    expect(readFileSync('src/components/Interval/map/useRouteStyling.ts', 'utf8')).toContain('...hoveredLineMatch(hoveredBranch)');
  });
});
