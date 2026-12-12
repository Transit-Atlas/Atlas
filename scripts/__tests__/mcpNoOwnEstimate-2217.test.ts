import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS } from '../../mcp/toolDefs';
import { readFileSync } from 'node:fs';

// #2217: route_now gave a passing time at one stop; a run added its own "about 4 min" for another stop.
describe('no made-up passing times or totals (#2217)', () => {
  it('instructions cover a figure the tool gives none for, not only one it says it has none for', () => {
    expect(INSTRUCTIONS).toContain('or gives none for what was asked (a time at a stop it didn\'t name, a total it didn\'t give)');
  });
  it('route_now says its passing time is only for the last stop passed', () => {
    expect(readFileSync('mcp/liveNowTools.ts', 'utf8')).toContain('Atlas gives a passing time only for that last stop');
  });
});
