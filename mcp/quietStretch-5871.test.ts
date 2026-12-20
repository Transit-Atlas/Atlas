import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';
import { USE_WHEN } from './toolUseWhen';

// CIV-5871 (#1781, RN8): "Are there stretches of the 504 where nothing has come for half an hour?" was answered from
// route_bunching's past week at the model's own 3x cut-off; route_now was never called, so its noneSeen figure (stops
// no vehicle passed in its last half hour) never reached the answer. The phrasing says neither "right now" (route_now's
// lead) nor bunching, so both descriptions now name it.
describe('a quiet stretch goes to route_now (CIV-5871)', () => {
  it("route_now's lead names nothing coming for half an hour", () => {
    expect(USE_WHEN.route_now).toContain('nothing come for half an hour');
    expect(USE_WHEN.route_now).toContain('nothing has come for half an hour');
    expect(TOOLS.find(t => t.name === 'route_now')!.description.startsWith(`${USE_WHEN.route_now} `)).toBe(true);
  });

  it('route_bunching points a last-half-hour quiet stretch to route_now', () => {
    const bunching = TOOLS.find(t => t.name === 'route_bunching')!.description;
    expect(bunching).toContain('no vehicle come in the last half hour, use route_now');
  });
});
