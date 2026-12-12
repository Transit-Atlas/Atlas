/**
 * CIV-4850: atlas-studio-dev reloads its code when the main checkout moves. A chat starts the dev server once and kept
 * the code it started with, so after a merge its tools were stale (round 5, 2026-12-09: no route_standards, stops or
 * from_date though main had them). Under the one-week bar (CIV-3490) it must never go stale on its own.
 *
 * Run from the main checkout, atlas-mcp.ts becomes this small supervisor: it runs the real server as a child, passes
 * stdio through, and when the checkout's HEAD changes it starts a fresh child once no call is in flight, replays the
 * chat's initialize to it, and tells the chat the tool list changed. Worktrees and ATLAS_MCP_RELOAD=0 run the server
 * directly, as before (ATLAS_MCP_RELOAD=1 supervises anywhere, for testing).
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { MCP_PRODUCT_NAME } from '../shared/pageNames';

export const RELOAD_CHILD_ENV = 'ATLAS_MCP_CHILD';
const POLL_MS = Number(process.env.ATLAS_MCP_RELOAD_POLL_MS) || 30_000;
/** The id a replayed initialize carries, so its answer is never passed to the chat. */
export const REPLAY_ID = '__atlas_dev_reload_initialize__';

type Message = { id?: string | number | null; method?: string; [k: string]: unknown };

/** True where the server runs from the main checkout (not a worktree), where merges land. */
export function isMainCheckout(root: string): boolean {
  try {
    const git = (arg: string) => execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', arg], { encoding: 'utf8' }).trim();
    return git('--git-dir') === git('--git-common-dir');
  } catch { return false; }
}

/**
 * The supervisor's bookkeeping, kept apart from processes so it can be tested: what the chat sent to set the session
 * up, which calls are still open, and whether a reload is waiting for them.
 */
export class ReloadGate {
  initialize: Message | null = null;
  initialized: Message | null = null;
  private open = new Set<string>();
  private wanted = false;
  /** A message from the chat: remembered if it sets up the session, counted if it waits for an answer. */
  fromChat(m: Message) {
    if (m.method === 'initialize') this.initialize = m;
    if (m.method === 'notifications/initialized') this.initialized = m;
    if (m.id != null && m.method) this.open.add(String(m.id));
  }
  /** A message from the server: an answer closes its call. Returns false for the replayed initialize's answer. */
  fromServer(m: Message): boolean {
    if (m.id === REPLAY_ID) return false;
    if (m.id != null && !m.method) this.open.delete(String(m.id));
    return true;
  }
  want() { this.wanted = true; }
  /** A reload runs only once one is wanted, the session is set up and no call is open. */
  ready(): boolean { return this.wanted && !!this.initialize && this.open.size === 0; }
  done() { this.wanted = false; }
}

/** The initialize answer, saying the tool list can change, so the chat reads it again after a reload. */
export function withListChanged(m: Message): Message {
  const result = m.result as { capabilities?: { tools?: Record<string, unknown> } } | undefined;
  if (!result?.capabilities?.tools) return m;
  return { ...m, result: { ...result, capabilities: { ...result.capabilities, tools: { ...result.capabilities.tools, listChanged: true } } } };
}

export function superviseReload(root: string, entry: string, argv: string[]): void {
  const head = () => { try { return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return null; } };
  const gate = new ReloadGate();
  let at = head();
  let child: ChildProcess;
  const write = (m: Message) => child.stdin?.write(`${JSON.stringify(m)}\n`);
  const start = () => {
    const c = spawn(process.execPath, [...argv, entry], { cwd: root, env: { ...process.env, [RELOAD_CHILD_ENV]: '1' }, stdio: ['pipe', 'pipe', 'inherit'] });
    child = c;
    createInterface({ input: c.stdout! }).on('line', line => {
      let m: Message | null = null;
      try { m = JSON.parse(line); } catch { /* not a protocol line: pass it on */ }
      if (m && !gate.fromServer(m)) { /* the replayed initialize's answer */ } else process.stdout.write(`${m ? JSON.stringify(withListChanged(m)) : line}\n`);
      if (gate.ready()) reload();
    });
    // Only the current child's exit ends the supervisor: a replaced child exits after the reload has moved on.
    c.on('exit', code => { if (c === child) process.exit(code ?? 0); });
  };
  const reload = () => {
    gate.done();
    const old = child;
    start();
    old.kill();
    write({ ...gate.initialize!, id: REPLAY_ID });
    if (gate.initialized) write(gate.initialized);
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })}\n`);
    console.error(`${MCP_PRODUCT_NAME}: reloaded for ${at?.slice(0, 9)}`);
  };
  start();
  createInterface({ input: process.stdin }).on('line', line => {
    try { gate.fromChat(JSON.parse(line)); } catch { /* passed on as is */ }
    child.stdin?.write(`${line}\n`);
  }).on('close', () => { child.kill(); process.exit(0); });
  setInterval(() => {
    const now = head();
    if (now && now !== at) { at = now; gate.want(); if (gate.ready()) reload(); }
  }, POLL_MS).unref();
}
