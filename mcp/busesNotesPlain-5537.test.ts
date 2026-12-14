// Atlas-Internal#1722 (CIV-5537): buses_needed's notes say what Atlas has no figure for, in plain words, naming the routes; never
// how Atlas's files are built ("this agency's file was built before Atlas worked out every frequency").
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

const BUILD_WORDS = /\b(file|built|rebuild|worked out every)\b/i;

describe('buses_needed notes use plain words (CIV-5537)', () => {
  it('the missing-target warning names the routes and no build step', () => {
    const one = MCP_ANSWER_NOTES.busesNoEveryFigure(7, ['29']);
    const many = MCP_ANSWER_NOTES.busesNoEveryFigure(7, ['29', '129', '329']);
    expect(one).not.toMatch(BUILD_WORDS);
    expect(many).not.toMatch(BUILD_WORDS);
    expect(many).toMatch(/29, 129 and 329/);
    expect(one).toMatch(/today's counts for it /);
    expect(many).toMatch(/today's counts for them /);
  });

  it('the missing-day note names no build step', () => {
    expect(MCP_ANSWER_NOTES.busesNoDayFigure('Saturday', 'vehicle figures')).not.toMatch(BUILD_WORDS);
  });
});
