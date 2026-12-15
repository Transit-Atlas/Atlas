import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_EXAMPLE_ANSWER, AI_EXAMPLE_MAP, AI_EXAMPLE_MAP_LABEL, AI_EXAMPLE_QUESTION } from '../featureInventory';
import { TIME_PERIODS } from '../rules/periods';
import { hourTime } from '../timeText';

// CIV-5839: the MCP Ask card's picture showed "Sunday · Midday" beside a question about Sunday mornings. Its map and label now
// come from the example's own data, and agree with the question and the answer's main figure.
describe('the Ask card picture matches its example (CIV-5839)', () => {
  const period = TIME_PERIODS.find(p => p.key === AI_EXAMPLE_MAP.period)!;

  it('draws the day the question asks about', () => {
    expect(AI_EXAMPLE_QUESTION).toContain(AI_EXAMPLE_MAP.day);
  });

  it('draws the part of the day holding the answer\'s main figure ("from 9 AM …")', () => {
    expect(AI_EXAMPLE_ANSWER).toContain(`from ${hourTime(period.startHour)}`);
  });

  it('labels the map with the day, the part of the day and its hours', () => {
    expect(AI_EXAMPLE_MAP_LABEL).toBe(`${AI_EXAMPLE_MAP.day} · ${period.label}, 9 AM–3 PM`);
  });

  it('the picture script reads the shared map and label, never typed', () => {
    const script = readFileSync(resolve(__dirname, '../../scripts/planner-pictures/capture.mts'), 'utf8');
    const line = script.split('\n').find(l => l.includes("'mcp-ask':"))!;
    expect(line).toContain('AI_EXAMPLE_MAP.period');
    expect(line).toContain('AI_EXAMPLE_MAP_LABEL');
    expect(line).not.toMatch(/label: '/);
  });
});
