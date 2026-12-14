/**
 * CIV-5499 (Ryan: "do we need to unify the columns at all or no", picked 1): the AI app, AI model and Atlas Studio version
 * tabs show the same core columns in the same order, right after the row's name; each tab's own columns come after them.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_TEST_COLUMN_KEYS, modelColumns, testColumns, versionColumns } from '../mcpTestColumns';

const keys = (cols: { key: string }[]) => cols.map(c => c.key);

describe('test-results tabs share the core columns (CIV-5499)', () => {
  it('the core is Questions, Scored, Passed, Failed, Pass rate', () => {
    expect(CORE_TEST_COLUMN_KEYS).toEqual(['questions', 'scored', 'passed', 'failed', 'rate']);
  });
  it.each([['app', testColumns], ['model', modelColumns], ['version', versionColumns]] as const)('the %s tab: name, then the core, then its extras', (_, cols) => {
    expect(keys(cols as { key: string }[]).slice(1, 1 + CORE_TEST_COLUMN_KEYS.length)).toEqual(CORE_TEST_COLUMN_KEYS);
  });
  it('the extras come last: rounds and last round on apps, cost on models', () => {
    expect(keys(testColumns).slice(-2)).toEqual(['rounds', 'last']);
    expect(keys(modelColumns).slice(-1)).toEqual(['cost']);
  });
  it('no page defines its own test-results column list', () => {
    for (const f of ['McpDocsPage.tsx', 'McpTestTallyTabs.tsx', ...readdirSync(join(process.cwd(), 'src/pages/mcp')).map(f => `mcp/${f}`)]) {
      expect(readFileSync(join(process.cwd(), 'src/pages', f), 'utf8')).not.toMatch(/key: 'scored', header/);
    }
  });
});
