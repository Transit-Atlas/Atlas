import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_EXAMPLE_ANSWER, AI_EXAMPLE_MAP_LABEL, AI_EXAMPLE_MAP_PERIODS, AI_EXAMPLE_QUESTION, AI_EXAMPLE_WINDOW } from '../featureInventory';
import { TIME_PERIODS } from '../rules/periods';
import { hourRange } from '../timeText';

// CIV-5839: the MCP Ask card's picture showed "Sunday · Midday" beside a question about Sunday mornings. Its maps and label
// now come from the example's own hours, and the drawn hours cover the whole question.
describe('the Ask card picture matches its example (CIV-5839)', () => {
  const periods = TIME_PERIODS.filter(p => AI_EXAMPLE_MAP_PERIODS.includes(p.key));
  const first = periods[0];
  const last = periods[periods.length - 1];

  it('draws the day the question asks about', () => {
    expect(AI_EXAMPLE_QUESTION).toContain(AI_EXAMPLE_WINDOW.day);
  });

  it('the drawn periods cover every hour of the question, with no gap between them', () => {
    expect(first.startHour).toBeLessThanOrEqual(AI_EXAMPLE_WINDOW.startHour);
    expect(last.endHour).toBeGreaterThanOrEqual(AI_EXAMPLE_WINDOW.endHour);
    periods.slice(1).forEach((p, i) => expect(p.startHour).toBe(periods[i].endHour));
  });

  it('draws only periods the question touches', () => {
    for (const p of periods) {
      expect(p.startHour < AI_EXAMPLE_WINDOW.endHour && p.endHour > AI_EXAMPLE_WINDOW.startHour).toBe(true);
    }
  });

  it('the answer\'s first trip falls inside the drawn hours', () => {
    const firstTrip = AI_EXAMPLE_ANSWER.match(/first trip leaves at (\d+):(\d+) AM/)!;
    const hour = Number(firstTrip[1]) + Number(firstTrip[2]) / 60;
    expect(hour).toBeGreaterThanOrEqual(first.startHour);
    expect(hour).toBeLessThan(last.endHour);
  });

  it('labels the picture with the day, every drawn period and their hours', () => {
    expect(AI_EXAMPLE_MAP_LABEL.startsWith(`${AI_EXAMPLE_WINDOW.day} · `)).toBe(true);
    for (const p of periods) expect(AI_EXAMPLE_MAP_LABEL).toContain(p.label);
    expect(AI_EXAMPLE_MAP_LABEL.endsWith(hourRange(first.startHour, last.endHour))).toBe(true);
  });

  it('the picture script reads the shared periods and label, never typed', () => {
    const script = readFileSync(resolve(__dirname, '../../scripts/planner-pictures/capture.mts'), 'utf8');
    const block = script.slice(script.indexOf("'mcp-ask':"), script.indexOf("'mcp-covers':"));
    expect(block).toContain('AI_EXAMPLE_MAP_PERIODS');
    expect(block).toContain('AI_EXAMPLE_MAP_LABEL');
    expect(block).not.toMatch(/label: '|p: '|day: '/);
  });
});
