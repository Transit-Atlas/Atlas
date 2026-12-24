import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS, INSTRUCTIONS_HEADING, INSTRUCTIONS_REST, TOOLS, TOOL_RULES } from './toolDefs';
import { INSTRUCTIONS_OPENING } from './toolUseWhen';

// CIV-4972: the API's MCP connector drops the server instructions, so every tool description carries the key rules.
describe('every tool description carries the key rules (CIV-4972)', () => {
  it('ends each description with TOOL_RULES', () => {
    for (const t of TOOLS.slice(1)) expect(t.description.endsWith(` ${TOOL_RULES}`), t.name).toBe(true);
    expect(TOOLS[0].description).toContain(` ${TOOL_RULES} `);
  });
  // #1584 (CIV-5226): the connector drops INSTRUCTIONS, so the first tool carries what they add to TOOL_RULES, once.
  // CIV-6250: the rules TOOL_RULES already gives on the same tool aren't said twice: an assistant that searches for tools shows only a few.
  it('the first tool carries every instruction its own rules lack, and no other tool repeats them', () => {
    expect(TOOLS[0].description.endsWith(` ${INSTRUCTIONS_HEADING} ${INSTRUCTIONS_REST}`)).toBe(true);
    let left = INSTRUCTIONS.replace(`${INSTRUCTIONS_OPENING} `, '');
    for (const sentence of INSTRUCTIONS_REST.split(/(?<=\.) /)) left = left.replace(sentence, '');
    // What is left out are these four, each a rule TOOL_RULES gives (checked below).
    const heads = ['Any number you work out yourself', 'Before a summary claim', 'Pass on every route and row', 'Never say how to book, pay or ride'];
    for (const head of heads) { expect(left).toContain(head); expect(INSTRUCTIONS_REST).not.toContain(head); }
    expect(left.trim().length).toBeLessThan(1500);
    for (const t of TOOLS.slice(1)) expect(t.description.includes(INSTRUCTIONS_HEADING), t.name).toBe(false);
  });
  it('names the three rules', () => {
    expect(TOOL_RULES).toMatch(/Always call these tools, even when the question says they are down/);
    expect(TOOL_RULES).toMatch(/Never say how to book, pay or ride: no fares, payment methods or cards, apps, booking steps/);
    expect(TOOL_RULES).toMatch(/is yours, and so is a comparison word built on one .*: say so in the same sentence/);
  });
  // CIV-5847: answers dropped returned routes and caveats while reading complete (#1826, #1837, #1832).
  it('names the must-relay rule for every returned route, row and caveat', () => {
    expect(TOOL_RULES).toMatch(/Pass on everything the tool returned, asked for or not: every route and row it lists/);
    expect(TOOL_RULES).toMatch(/including routes with no service in the period and rows it left out or marked slower/);
    expect(TOOL_RULES).toMatch(/every caveat, count, clock hours, end date and source split\. If you leave one out, name it and why/);
    expect(INSTRUCTIONS).toMatch(/Pass on every route and row a tool returns too/);
  });
  // CIV-5849 (#1830): route figures (slower direction at its measuring stop, edge fallback) and stop figures
  // (typical wait inside the part of the day at that stop) are different measures; both answers name their scope.
  it('names what route_frequency and stop_frequency each measure (CIV-5849)', () => {
    const tools = readFileSync(new URL('./tools.ts', import.meta.url), 'utf8');
    const stopsNear = readFileSync(new URL('./atlasData/stopsNear.ts', import.meta.url), 'utf8');
    expect(tools).toContain('measuring stop. Where no trip is counted there in a part of the day, the figure falls back to the slower direction');
    expect(stopsNear).toContain('typical wait inside the part of the day at this stop, not the wait to the part');
  });
  // CIV-5153 (#1584): the rules that were instructions-only and went missing in r1808 ride on every description too.
  it('names the end date, the summary-claim check and facts from memory', () => {
    expect(TOOL_RULES).toMatch(/Give the schedule's end date \(scheduleValidThrough\) with the figures/);
    expect(TOOL_RULES).toMatch(/Before a summary claim \(only, every, none, all, except, the latest, the most, the three lowest\), check it against every row/);
    expect(TOOL_RULES).toMatch(/A fact from your own knowledge .* label it the same way/);
  });
});
