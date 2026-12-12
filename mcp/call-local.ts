/**
 * Calls a checkout's local MCP server (atlas-studio-dev's code) with a list of tool calls and saves the answers, as the
 * MCP chat's golden runs and round graders do. It sends a real client name (MCP_GRADER_CLIENT), so the MCP page lists
 * these calls as Atlas checks: round 5's graders wrote their own caller and sent "g", which showed as an unknown app.
 *
 *   npx tsx mcp/call-local.ts <checkout root> <calls.json> <out.json>
 *
 * calls.json: [["route_frequency", {"agency": "TTC", "route": "504"}], ...]. out.json: [{ call, result }] in the same order.
 * The server runs with ATLAS_MCP_RELOAD=0, so it is called as it stands.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MCP_GRADER_CLIENT } from '../shared/mcpTestTally';

const [root, callsPath, out] = process.argv.slice(2);
if (!root || !callsPath || !out) { console.error('usage: call-local.ts <checkout root> <calls.json> <out.json>'); process.exit(2); }
const calls = JSON.parse(readFileSync(callsPath, 'utf8')) as Array<[string, Record<string, unknown>]>;
const server = spawn(process.execPath, [resolve(root, 'node_modules/tsx/dist/cli.mjs'), resolve(root, 'mcp/atlas-mcp.ts')], {
  cwd: root, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ATLAS_MCP_RELOAD: '0' },
});
const answers = new Map<number, { result?: unknown; error?: unknown }>();
let buf = '';
server.stdout.on('data', (d: Buffer) => {
  buf += d;
  for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line) as { id?: number; result?: unknown; error?: unknown };
    if (typeof m.id === 'number') answers.set(m.id, m);
  }
  if (answers.size >= calls.length + 1) finish();
});
const send = (id: number, method: string, params: unknown) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
send(0, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: MCP_GRADER_CLIENT, version: '1' } });
calls.forEach(([name, args], i) => send(i + 1, 'tools/call', { name, arguments: { ...args, question: `check ${name}`, question_id: `check${String(i).padStart(4, '0')}` } }));
const giveUp = setTimeout(() => { console.error(`timed out with ${answers.size - 1} of ${calls.length} answers`); server.kill(); process.exit(1); }, 600_000);
function finish() {
  clearTimeout(giveUp);
  writeFileSync(out, JSON.stringify(calls.map((call, i) => ({ call, result: answers.get(i + 1)?.result ?? answers.get(i + 1)?.error })), null, 1));
  console.log(`${calls.length} calls answered: ${out}`);
  server.kill();
  process.exit(0);
}
