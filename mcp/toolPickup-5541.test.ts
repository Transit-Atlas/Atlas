import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS, INSTRUCTIONS_REST, TOOLS, TOOL_RULES } from './toolDefs';
import { COVERS_NOT_BOOKING, INSTRUCTIONS_OPENING, SERVER_DESCRIPTION, USE_WHEN } from './toolUseWhen';
import { MCP_SERVER_TITLE } from '../shared/pageNames';

// CIV-5541 (#1718), Product's option 1: apps skipped Atlas for a plain transit question unless it was named.
describe('apps can tell when to call Atlas (CIV-5541)', () => {
  it('route_frequency comes first and carries the instructions; each lead opens its tool', () => {
    expect(TOOLS[0].name).toBe('route_frequency');
    expect(TOOLS[0].description).toContain(INSTRUCTIONS_REST);
    // CIV-5541 led 6 tools; round b3 (#1839 and others) added route_speed, routes_near, route_standards, on_demand_zones and network_now; #1807 buses_needed; CIV-6250 night_service; CIV-6859 (#2067) explain_method; CIV-7463 transfer_waits.
    expect(Object.keys(USE_WHEN)).toHaveLength(15);
    for (const [name, lead] of Object.entries(USE_WHEN)) expect(TOOLS.find(t => t.name === name)!.description.startsWith(`${lead} `), name).toBe(true);
  });
  it('CIV-7463: a wait after getting off another route goes to transfer_waits, never the second route\'s frequency', () => {
    expect(USE_WHEN.transfer_waits).toMatch(/How often the second route runs is not that wait/);
    for (const tool of ['stop_frequency', 'route_frequency']) expect(USE_WHEN[tool], tool).toMatch(/arrive on|changing from another route/);
    for (const tool of ['stop_frequency', 'route_frequency']) expect(USE_WHEN[tool], tool).toContain('use transfer_waits');
  });
  it('the instructions open, self-contained, within the first 512 characters', () => {
    expect(INSTRUCTIONS.startsWith(INSTRUCTIONS_OPENING)).toBe(true);
    expect(INSTRUCTIONS_OPENING.length).toBeLessThanOrEqual(512);
  });
  it('#1726: the coverage line is the settled one everywhere, never "schedules only"', () => {
    expect(TOOL_RULES).toContain(COVERS_NOT_BOOKING);
    expect(INSTRUCTIONS).toContain(COVERS_NOT_BOOKING);
    expect(`${TOOL_RULES} ${INSTRUCTIONS}`).not.toMatch(/schedules only/);
  });
  it('the server has a description and a plain ASCII name', () => {
    expect(SERVER_DESCRIPTION.length).toBeGreaterThan(40);
    expect(/^[\x20-\x7e]+$/.test(MCP_SERVER_TITLE)).toBe(true);
  });
});
