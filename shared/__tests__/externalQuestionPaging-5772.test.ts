import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_QUESTIONS_SQL, externalQuestionPage, offsetOf } from '../mcpLinks';

// CIV-5772 (Ryan's spec: "listing every asked question"): the External questions come a page at a time, never one
// unbounded answer, and the Questions page can read every page.
describe('External questions are read a page at a time (CIV-5772)', () => {
  it('the query takes a limit and an offset', () => {
    expect(EXTERNAL_QUESTIONS_SQL).toMatch(/LIMIT \? OFFSET \?`?$/);
  });
  it('a page says whether older questions follow', () => {
    expect(externalQuestionPage([1, 2, 3], 2)).toEqual({ questions: [1, 2], more: true });
    expect(externalQuestionPage([1, 2], 2)).toEqual({ questions: [1, 2], more: false });
  });
  it('offsets are whole numbers from 0', () => {
    expect(offsetOf(null)).toBe(0);
    expect(offsetOf('50')).toBe(50);
    expect(offsetOf('-3')).toBe(0);
    expect(offsetOf('abc')).toBe(0);
    expect(offsetOf('7.9')).toBe(7);
  });
  it('the worker reads one more than a page, at the asked offset, and stays capped by limitParam', () => {
    const worker = readFileSync(resolve(__dirname, '../../workers/atlas-mcp/src/index.ts'), 'utf8');
    const route = worker.slice(worker.indexOf("area === 'questions'"), worker.indexOf("if (area !== 'testers')"));
    expect(route).toContain('limitParam(url, MCP_EXTERNAL_QUESTIONS_SHOWN)');
    expect(route).toMatch(/bind\(limit \+ 1, offsetOf\(url\.searchParams\.get\('offset'\)\)\)/);
    expect(route).toContain('externalQuestionPage(rows, limit)');
  });
  it('the local API passes the offset on, and the Questions page offers the next page', () => {
    const local = readFileSync(resolve(__dirname, '../../local-api/mcp-testers.ts'), 'utf8');
    expect(local).toMatch(/\/admin\/questions\?limit=\$\{MCP_EXTERNAL_QUESTIONS_SHOWN\}&offset=\$\{offsetOf\(params\.get\('offset'\)\)\}/);
    const page = readFileSync(resolve(__dirname, '../../src/pages/McpQuestionsPage.tsx'), 'utf8');
    expect(page).toMatch(/external\.more && .*onClick=\{external\.showMore\}/);
  });
});
