/**
 * CIV-4222: the Mac's local atlas-studio server records every tool call, one JSON line per call, in
 * `_reports/mcp-calls/<YYYY-MM>.jsonl` in the main checkout (git-excluded, beside the test rounds), kept forever: these are
 * our own calls (Ryan, 2026-12-05, picked 1). ATLAS_MCP_CALL_LOG names another folder; "off" records nothing.
 * A call is never held up or failed by its log line.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { groupCalls, type McpCallGroup, type McpLocalCall } from '../shared/mcpCallLog';
import { isLocalCheckClient, tagsOfLocalClient } from '../shared/mcpTestTally';
import { MCP_PRODUCT_NAME } from '../shared/pageNames';

/** The log folder, or null when logging is off or the main checkout can't be found. */
export function callLogDir(env: Record<string, string | undefined> = process.env): string | null {
  if (env.ATLAS_MCP_CALL_LOG === 'off') return null;
  if (env.ATLAS_MCP_CALL_LOG) return env.ATLAS_MCP_CALL_LOG;
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return resolve(dirname(common), '_reports/mcp-calls');
  } catch { return null; }
}

const MAX_ERROR = 2000;
export const cutError = (text: string) => (text.length > MAX_ERROR ? `${text.slice(0, MAX_ERROR)}…` : text);

export function recordCall(dir: string | null, call: McpLocalCall): void {
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `${call.at.slice(0, 7)}.jsonl`), `${JSON.stringify(call)}\n`);
  } catch (e) { console.error(`${MCP_PRODUCT_NAME}: the call wasn't logged (${(e as Error).message})`); }
}

/** Every logged call's totals per app and tool, for the MCP page, our own checks left out (isLocalCheckClient); null when there is no log folder. */
/** CIV-5978: `since` (an ISO time) keeps only the calls from then on. */
export function localCallGroups(dir: string | null = callLogDir(), since: string | null = null): McpCallGroup[] | null {
  if (!dir || !existsSync(dir)) return null;
  const calls: McpLocalCall[] = [];
  for (const f of readdirSync(dir).filter(n => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort()) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const call = JSON.parse(line) as McpLocalCall;
        if ((!since || call.at >= since) && !isLocalCheckClient(call.client)) calls.push(call);
      } catch { /* a line cut short by a crash */ }
    }
  }
  return groupCalls(calls, tagsOfLocalClient);
}
