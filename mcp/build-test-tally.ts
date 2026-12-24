/**
 * CIV-4221: writes shared/data/mcp-test-tally.json from the saved test rounds, for the MCP page and Studio's AI page.
 * The runners call it after each round and score-round.ts after each scoring, so the table follows every round.
 * usage: npx tsx mcp/build-test-tally.ts [reports dir]   (default: _reports/mcp-tests in the main checkout)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildTally } from './testTally.js';
import { TEST_LOG_FILE } from '../scripts/lib/atlasInternal.js';

export const TALLY_PATH = resolve(import.meta.dirname, '../shared/data/mcp-test-tally.json');

/** The main checkout's reports folder, also from a worktree (the folder is git-excluded, so only the main checkout has it). */
export function defaultReportsDir(): string {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
  return resolve(dirname(common), '_reports/mcp-tests');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? defaultReportsDir();
  const tally = buildTally(dir, readFileSync(TEST_LOG_FILE(), 'utf8'));
  writeFileSync(TALLY_PATH, `${JSON.stringify(tally, null, 1)}\n`);
  for (const a of tally.apps) console.log(`${a.app}: ${a.questions} questions, ${a.scored ? `${a.passed} passed, ${a.failed} failed` : 'not scored'}, last ${a.lastRound}; bank: ${a.bankRight} of ${a.bankGraded} different questions right (${a.meetsBar ? 'meets' : 'below'} the bar)`);
  console.log(`not counted: ${tally.notCounted.length} files`);
}
