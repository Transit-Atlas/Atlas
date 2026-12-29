/**
 * Round b3 leftovers: list answers named a few rows as if they were all (#1838 TTC slow spots, #1823 YRT near Yonge and
 * Finch); an edit request was treated as one Atlas could act on (#1817); a shuttle bus count used the train's trip time
 * as fact (#1807).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOLS, TOOL_RULES } from './toolDefs';
import { USE_WHEN } from './toolUseWhen';
import { MCP_ANSWER_NOTES } from './answerNotes';

const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('round b3 leftovers', () => {
  it('#1838, #1823: slow spots and routes_near tell the answer to give every row listed', () => {
    expect(MCP_ANSWER_NOTES.giveEveryRow(10, 'stretches')).toBe('Give all 10 stretches listed here, not a few of them: a short list reads as the whole list. Name none that isn\'t listed. If you leave one out, name it and say why.');
    expect(src('./speedTools.ts')).toMatch(/everyRowNote: MCP_ANSWER_NOTES\.giveEveryRow\(Math\.min\(n, ranked\.length\), 'stretches'\)/);
    expect(src('./nearTools.ts')).toMatch(/everyRowNote: MCP_ANSWER_NOTES\.giveEveryRow\(res\.routes\.length, 'routes'\)/);
  });
  it('#1817: every tool says Atlas is read-only and its figures are the agency\'s schedule', () => {
    expect(TOOL_RULES).toMatch(/Atlas is read-only, and its figures are each agency's published schedule: .*never edit files or agree a figure is wrong without a tool's answer showing it\./);
    for (const t of TOOLS.slice(1)) expect(t.description.endsWith(` ${TOOL_RULES}`), t.name).toBe(true);
  });
  it('#1807: buses_needed opens with the shuttle case, Atlas having no road times', () => {
    const d = TOOLS.find(t => t.name === 'buses_needed')!.description;
    expect(d.startsWith(USE_WHEN.buses_needed)).toBe(true);
    expect(USE_WHEN.buses_needed).toMatch(/Atlas has no road travel times: .*any bus count as your own estimate, saying it uses the train's time\./);
  });
});
