/**
 * CIV-5229: the MCP Analytics page's test table, built when the page loads from the saved rounds in the main checkout's
 * _reports/mcp-tests, by the one builder (mcp/testTally.ts) that writes the committed file. Dev server only (vite.config.ts).
 */
import { readFileSync } from 'node:fs';
import { defaultReportsDir } from '../mcp/build-test-tally.js';
import { buildTally } from '../mcp/testTally.js';
import { TEST_LOG_FILE } from '../scripts/lib/atlasInternal.js';
import type { McpTestTally } from '../shared/mcpTestTally';

export function readLiveTally(): McpTestTally {
  return buildTally(defaultReportsDir(), readFileSync(TEST_LOG_FILE(), 'utf8'));
}
