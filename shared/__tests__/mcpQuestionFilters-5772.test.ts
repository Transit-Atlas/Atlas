import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUESTION_ALL_LINKS, inDateWindow, matchesLink, matchesResult, questionLinks } from '../mcpQuestionFilters';

// CIV-5772 (brief: "listing every asked question with its filters (link, app, date, pass/fail where known)").
describe('the Questions page filters (CIV-5772)', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  it('date windows count back from now; Any time keeps everything', () => {
    expect(inDateWindow('2026-12-10', 'week', now)).toBe(true);
    expect(inDateWindow('2026-12-01', 'week', now)).toBe(false);
    expect(inDateWindow('2026-11-20T09:00:00Z', 'month', now)).toBe(true);
    expect(inDateWindow('2020-01-01', 'all', now)).toBe(true);
  });
  it('result: failed at least once, or scored and never failed', () => {
    expect(matchesResult({ passed: 3, failed: 1 }, 'failed')).toBe(true);
    expect(matchesResult({ passed: 3, failed: 1 }, 'passed')).toBe(false);
    expect(matchesResult({ passed: 0, failed: 0 }, 'passed')).toBe(false);
    expect(matchesResult({ passed: 0, failed: 0 }, 'all')).toBe(true);
  });
  it('link: every link, or one', () => {
    const rows = [{ at: '', tester: 'B', question: 'q', calls: 1 }, { at: '', tester: 'A', question: 'q', calls: 1 }, { at: '', tester: 'B', question: 'r', calls: 2 }];
    expect(questionLinks(rows)).toEqual(['A', 'B']);
    expect(rows.filter(r => matchesLink(r, QUESTION_ALL_LINKS))).toHaveLength(3);
    expect(rows.filter(r => matchesLink(r, 'A'))).toHaveLength(1);
  });
  it('the page opens on every link question, with no group menu to hide them (CIV-5979: only link questions are left)', () => {
    const page = readFileSync(resolve(__dirname, '../../src/pages/McpQuestionsPage.tsx'), 'utf8');
    expect(page).not.toContain('useInclude(');
  });
});
