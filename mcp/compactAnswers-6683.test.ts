/**
 * CIV-6683: a tool's answer goes out as JSON with no indents, one row of a list per line, and reads back as exactly the value the tool gave.
 */
import { describe, expect, it } from 'vitest';
import { mcpAnswerLines } from '../shared/mcpAnswerLines';
import { readPins } from './gate/gateFiles';
import { runTool } from './rpc';

const answers = readPins().filter(p => p.ok);

describe('compact MCP answers (CIV-6683)', () => {
  it('every pinned answer goes out smaller, with no indents and the same content', async () => {
    expect(answers.length).toBeGreaterThan(250);
    for (const pin of answers) {
      const value: unknown = JSON.parse(pin.text);
      const { text } = await runTool(() => value, {});
      expect(text, pin.id).not.toMatch(/\n /);
      expect(text.length, pin.id).toBeLessThanOrEqual(pin.text.length);
      expect(mcpAnswerLines(text), pin.id).toBe(pin.text);
    }
  });
  it('each row of a list has its own line, and fields with no value are left out as JSON does', async () => {
    const { text } = await runTool(() => ({ route: '504', none: undefined, rows: [{ to: 'A', waits: [5, 10] }, { to: 'B', waits: [] }] }), {});
    expect(text).toBe('{"route":"504",\n"rows":[\n{"to":"A","waits":[5,10]},\n{"to":"B","waits":[]}\n]}');
  });
  it('text that is not JSON stays as it is', () => {
    expect(mcpAnswerLines('No agency named "Atlantis".')).toBe('No agency named "Atlantis".');
  });
});
