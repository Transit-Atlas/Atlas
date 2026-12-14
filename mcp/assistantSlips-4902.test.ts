/**
 * CIV-4902: the round 5 rerun's remaining slips each get a figure or note in the answer itself: route_standards counts each
 * part of the day's misses (AG6), route_reliability's ranking counts its routes (LL4) and a one-period answer says its late
 * stops are that period's (L5), and branchShared says a stretch names only its first and last stops (M7).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

const src = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');

describe('round 5 slips answered in the tools (CIV-4902)', () => {
  it('route_standards counts misses per part of the day', () => expect((src('tools.ts') + src('routeSpanTools.ts'))).toMatch(/missesByPartOfDay: Object\.fromEntries\(periods\.map/));
  it("route_reliability's ranking counts its routes", () => expect(src('liveTools.ts')).toMatch(/routesListed: routes\.length/));
  it('a one-period reliability answer says its late stops are that period only', () => {
    expect(src('liveTools.ts')).toMatch(/band \? \{ onePartOfDay: MCP_ANSWER_NOTES\.reliabilityOnePart\(bandLabel\(band\)\) \}/);
    expect(MCP_ANSWER_NOTES.reliabilityOnePart('Evening')).toContain("Don't say a stop is late only in Evening");
  });
  it('branchShared says a stretch names only its first and last stops', () => expect(MCP_ANSWER_NOTES.branchShared).toContain('every train or bus stops at it'));
});
