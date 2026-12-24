import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

// Transit-Atlas/Atlas-Internal#2216: Galveston's Downtown runs on Fridays too, but its weekday row was missing, and the answer
// "It runs on Saturday and Sunday" denied it. The note says what Atlas has, and asks for the same in the answer.
describe('a route Atlas has only on other days (#2216)', () => {
  it('says which days Atlas has, and never that those are the days it runs', () => {
    const note = MCP_ANSWER_NOTES.routeOnOtherDays('Downtown', 'Island Transit (Galveston)', 'Weekday', ['Saturday', 'Sunday']);
    expect(note).toMatch(/^Atlas has no weekday figures for a route matching "Downtown" at Island Transit \(Galveston\); it has Saturday and Sunday figures: call again/);
    expect(note).toContain("never that it doesn't run on weekdays");
    expect(note).not.toMatch(/It runs on/);
  });
});
