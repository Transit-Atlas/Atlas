import { describe, expect, it } from 'vitest';
import { ENGAGED_EVENTS } from '../../../shared/analyticsReport';
import { ANALYTICS_EVENTS } from '../../lib/analyticsEvents';

// CIV-5781 (Ryan, 2026-12-14, "Sure" to "engaged visits: share of visits that picked a route or stop or exported a map"):
// the engaged-visit definition names only events Atlas actually sends, so a renamed event can't silently empty the tile.
describe('engaged visits (CIV-5781)', () => {
  it('counts route and stop picks and map exports, each an event Atlas sends', () => {
    expect([...ENGAGED_EVENTS].sort()).toEqual(['map_exported', 'route_selected', 'stop_selected']);
    for (const e of ENGAGED_EVENTS) expect(ANALYTICS_EVENTS as readonly string[]).toContain(e);
  });
});
