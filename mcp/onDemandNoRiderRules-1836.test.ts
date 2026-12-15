/**
 * Atlas-Internal#1836 (round b3 OD2, OD4): on_demand_zones' description still promised "who can ride" after CIV-5097
 * dropped who-may-ride rules (how-to-ride information, CIV-1784), so answers looked for an age rule or gave one from memory.
 * The description no longer promises it, and each zone answer says Atlas has none.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('on-demand answers say Atlas has no rider rules (#1836)', () => {
  it('the description no longer offers who can ride, and says it has no such rules', () => {
    const d = TOOLS.find(t => t.name === 'on_demand_zones')!.description;
    expect(d).not.toMatch(/who can ride/);
    expect(d).toMatch(/no rules on who may ride, such as ages/);
  });
  it('every zone answer carries the note, from the shared base', () => {
    const src = readFileSync(new URL('./onDemandTools.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const base = \{[^\n]*riderRulesNote: MCP_ANSWER_NOTES\.onDemandNoRiderRules/);
    expect(MCP_ANSWER_NOTES.onDemandNoRiderRules).toMatch(/Atlas has no rules on who may ride .*give none from your own knowledge/);
  });
});
