import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { unknownArguments, withArgumentChecks } from './argumentCheck';
import { MCP_ANSWER_NOTES as N } from './answerNotes';

const tools = [
  { name: 'route_frequency', inputSchema: { properties: { agency: {}, route: {}, day: {}, question: {}, question_id: {} }, required: ['agency', 'route'] } },
  { name: 'rank_agencies', inputSchema: { properties: { agency: {}, region: {} }, required: [] } },
];
const echo = withArgumentChecks({ route_frequency: async (a: Record<string, unknown>) => ({ got: a }), rank_agencies: async (a: Record<string, unknown>) => ({ got: a }) }, tools);

// Transit-Atlas/Atlas-Internal#1670 (CIV-5359) and #1634.
describe('every call\'s arguments are checked against the tool\'s schema', () => {
  it('an agency sent empty, or left out, says no agency was given (#1670)', async () => {
    await expect(echo.route_frequency({ agency: '', route: '504' })).rejects.toThrow(N.giveAgency);
    await expect(echo.route_frequency({ agency: '   ', route: '504' })).rejects.toThrow(N.giveAgency);
    await expect(echo.route_frequency({ route: '504' })).rejects.toThrow(N.giveAgency);
  });

  it('an empty optional agency is read as left out', async () => {
    expect(await echo.rank_agencies({ agency: '', region: 'Ontario' })).toEqual({ got: { region: 'Ontario' } });
  });

  it('names an argument the tool doesn\'t take as ignored (#1634: route_frequency with period "now")', async () => {
    const out = await echo.route_frequency({ agency: 'TTC', route: '504', period: 'now', question_id: 'ab12cd34' }) as Record<string, unknown>;
    expect(out.ignoredArguments).toEqual(['period']);
    expect(out.ignoredArgumentsNote).toBe('"period" isn\'t an argument of this tool, so the answer doesn\'t use it. Say so if it mattered to the question, and call again with the tool\'s own arguments.');
    expect(unknownArguments(tools[0].inputSchema, { agency: 'TTC', route: '504' })).toEqual([]);
  });

  it('the agency-wide reliability ranking says a part of the day isn\'t applied (#1634, guard)', () => {
    const src = readFileSync(new URL('./liveTools.ts', import.meta.url), 'utf8');
    expect(src).toContain('...(band ? { periodNotApplied: MCP_ANSWER_NOTES.rankingWholeDay(bandLabel(band)) } : {})');
    expect(N.rankingWholeDay('AM peak')).toMatch(/^The agency-wide ranking is for the whole day only/);
    expect(readFileSync(new URL('./serverTools.ts', import.meta.url), 'utf8')).toContain('withArgumentChecks(withSharedNamesSettled(withScheduleWarning(');
  });
});
