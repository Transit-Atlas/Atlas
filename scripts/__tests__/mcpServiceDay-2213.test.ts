import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS, SERVICE_DAY_RULE, TOOLS } from '../../mcp/toolDefs';
import { TIME_PERIODS, formatPeriodHourLong, periodWithHours } from '../../shared/config';
import { serviceDayOf } from '../../shared/nowClock';

// #2213: asked about 1:30 AM on a Sunday, a run said Atlas doesn't say which day's schedule applies.
describe('the service-day rule in the MCP text (#2213)', () => {
  it('names the end of the service day and the after-midnight example from the period table', () => {
    expect(SERVICE_DAY_RULE).toContain(`until ${formatPeriodHourLong(TIME_PERIODS[0].startHour)} the next morning`);
    expect(SERVICE_DAY_RULE).toContain(`1:30 AM on a Sunday is Saturday's ${periodWithHours('late')}`);
  });

  it('matches what the "now" tools work out for 1:30 AM Sunday', () => {
    expect(serviceDayOf(0, 1)).toEqual({ day: 'Saturday', afterMidnight: true });
  });

  it('is in the instructions and in every tool day description', () => {
    expect(INSTRUCTIONS).toContain(SERVICE_DAY_RULE);
    const withDay = TOOLS.filter(t => (t.inputSchema.properties as Record<string, { description?: string }>).day);
    expect(withDay.length).toBeGreaterThan(0);
    for (const t of withDay) expect((t.inputSchema.properties as Record<string, { description?: string }>).day.description, t.name).toContain(SERVICE_DAY_RULE);
  });
});
