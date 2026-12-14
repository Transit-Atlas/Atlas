/**
 * #1710 (CIV-5488): a list cut short says how many were left out. Every tool is named here with the lists it cuts and the
 * field that counts the rest, or [] when it cuts none that this check covers; a new tool must be added.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';
import { MCP_ANSWER_NOTES } from './answerNotes';

/** tool -> [file, the text that counts what a cut list left out]. */
const CUT_LISTS: Record<string, Array<[string, RegExp]>> = {
  route_speed: [['speedTools.ts', /withoutFigureMore: MCP_ANSWER_NOTES\.moreLeftOut/], ['speedTools.ts', /more: `\$\{slowest\.length - n\} more stretches/]],
  network_slow_spots: [['speedTools.ts', /ranked\.length > n \? \{ more: MCP_ANSWER_NOTES\.moreLeftOut/]],
  frequent_coverage: [['coverageTools.ts', /hits\.length > COVERAGE_METROS_SHOWN \? \{ more:/]],
  transfer_waits: [['transferTools.ts', /\[`\$\{key\}More`\]: N\.moreLeftOut/]],
  find_route: [['findRouteList.ts', /left > 0 \? \{ routesNote: MCP_ANSWER_NOTES\.moreLeftOut/]],
  stop_now: [['liveNowTools.ts', /stopsWithoutArrivals: MCP_ANSWER_NOTES\.stopsNoArrivals/], ['liveNowTools.ts', /stopsNotRead: MCP_ANSWER_NOTES\.stopsNotRead/]],
  routes_by_hours: [['routeSpanTools.ts', /routesWithNoTimesNote: MCP_ANSWER_NOTES\.routesWithNoTimes/]],
};
const NO_CUTS_CHECKED = TOOLS.map(t => t.name).filter(n => !(n in CUT_LISTS));

describe('cut lists say how many were left out (#1710)', () => {
  it('every tool is named: with its cut lists, or as having none checked here', () => {
    expect([...Object.keys(CUT_LISTS), ...NO_CUTS_CHECKED].sort()).toEqual(TOOLS.map(t => t.name).sort());
    for (const tool of Object.keys(CUT_LISTS)) expect(TOOLS.some(t => t.name === tool), tool).toBe(true);
  });
  it('each cut list counts the rest', () => {
    for (const [tool, sites] of Object.entries(CUT_LISTS)) for (const [file, pattern] of sites) expect(readFileSync(join(import.meta.dirname, file), 'utf8'), `${tool} in ${file}`).toMatch(pattern);
  });
  it('the shared line says how many and how to see them', () => {
    expect(MCP_ANSWER_NOTES.moreLeftOut(7, 'stretches with a figure', 'ask with a higher limit')).toBe('7 more stretches with a figure not listed here; ask with a higher limit.');
  });
});
