import { describe, expect, it } from 'vitest';
import { runsOneDirection } from '../../mcp/atlasData';

// #2095 (CIV-3789): STL's 12 gives every trip direction 0, its trips out and back included, and route_frequency still
// said it read the route's slower direction.
const rows = (...dirs: Array<number | string | undefined>) => ({ rows: dirs.map(directionId => ({ directionId })) }) as unknown as Parameters<typeof runsOneDirection>[0];

describe('a route whose schedule gives one direction (#2095)', () => {
  it('is one direction when every row has the same direction, and not when both run', () => {
    expect(runsOneDirection(rows(0, 0, undefined))).toBe(true);
    expect(runsOneDirection(rows(1))).toBe(true);
    expect(runsOneDirection(rows(0, '1'))).toBe(false);
    expect(runsOneDirection(rows())).toBe(false);
  });
});
