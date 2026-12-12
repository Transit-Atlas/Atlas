import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-4222 (Ryan, 2026-12-05: "I don't think any links should be hardcoded right"): a link's settings (internal, daily
 * cap, the weekly review's exclusion) live on its record in the tester table, set on the MCP page. No code, config or
 * migration names a link. The names below are today's links; a new one need not be added for the rule to hold, since
 * the name-keyed config (TESTER_DAILY_CAPS) and name comparisons are caught on their own.
 */
// CIV-4237: the renamed links' new names too (renamed on the MCP page, never in code).
const LINK_NAMES = ['MCP check', 'ryan', 'atlas-bug-triage', 'Internal Testing', 'MCP chat', 'MCP chat 2', 'mcp-chat', 'mcp-tests', 'bug-triage', 'Elias', 'elias'];
/** A name as a literal inside a RegExp: every special character escaped, not just dashes (CIV-4262). */
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
const ROOT = new URL('../../../', import.meta.url).pathname;
const FILES = [
  ...['workers/atlas-mcp/src', 'workers/atlas-mcp/migrations'].flatMap(d => readdirSync(join(ROOT, d)).filter(f => !f.endsWith('.test.ts')).map(f => join(d, f))),
  'workers/atlas-mcp/wrangler.jsonc', 'workers/atlas-mcp/wrangler.pilot-test.jsonc',
  'mcp/weeklyReview.ts', 'shared/mcpCallLog.ts', 'shared/mcpTesters.ts', 'shared/mcpLinks.ts', 'local-api/mcp-testers.ts', 'src/pages/McpDocsPage.tsx', 'shared/mcpDocsCopy.ts',
];

describe('no MCP link is named in code or config (CIV-4222)', () => {
  for (const file of FILES) {
    it(file, () => {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const name of LINK_NAMES) expect(text, name).not.toMatch(new RegExp(`['"\`]${escapeRegExp(name)}['"\`]`));
      expect(text).not.toMatch(/TESTER_DAILY_CAPS|INTERNAL_TESTER/);
      expect(text).not.toMatch(/\b(?:tester|name)\s*===?\s*['"`]/);
    });
  }
});
