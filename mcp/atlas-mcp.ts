/**
 * CIV-1650: a private, local, read-only MCP server for Atlas (Ryan's "1", 2026-11-17). It runs on this Mac over stdio
 * and answers planner questions from Atlas's processed per-agency route files (mcp/atlasData.ts), with the
 * map's own numbers. It reads only what the hosted server reads (CIV-2914), from the cloud. Nothing is uploaded; the
 * only thing written is its call log on this Mac (CIV-4222, localCallLog.ts). It is not deployed anywhere: it is
 * atlas-studio-dev, for testing MCP code before it deploys.
 *
 * Setup for Claude Code and Claude Desktop: mcp/README.md.
 *
 * Speaks MCP's stdio transport directly (newline-delimited JSON-RPC 2.0: initialize, tools/list, tools/call, ping),
 * so it adds no dependency. Logs go to stderr; stdout carries only protocol messages.
 */
// CIV-4187: the local dev MCP runs on the Mac, so the agencies' `shows` settings read "mac" (first import: before any list is built).
import '../shared/agencyShowsMac';
// CIV-4850: from the main checkout, run the server as a child that reloads when main moves (mcp/devReload.ts).
{
  const { isMainCheckout, superviseReload, RELOAD_CHILD_ENV } = await import('./devReload');
  const { resolve } = await import('node:path');
  const root = resolve(import.meta.dirname, '..');
  if (!process.env[RELOAD_CHILD_ENV] && process.env.ATLAS_MCP_RELOAD !== '0' && (process.env.ATLAS_MCP_RELOAD === '1' || isMainCheckout(root))) {
    superviseReload(root, import.meta.filename, process.execArgv.length ? process.execArgv : [resolve(root, 'node_modules/tsx/dist/cli.mjs')]);
    await new Promise(() => {}); // the supervisor runs from here on; the server below runs in its child
  }
}
import { createInterface } from 'node:readline';
import { initializeResult, runTool, toolCallResult } from './rpc';
import { MCP_PRODUCT_NAME } from '../shared/pageNames';

// Anything an imported module prints must not reach stdout, which is the protocol channel.
console.log = (...args: unknown[]) => console.error(...args);
const data = await import('./atlasData');
const tools = await import('./tools');
const { INSTRUCTIONS } = tools;
type Args = Record<string, unknown>;
// CIV-2914: atlas-studio-dev exists only to test MCP code before it deploys, so it reads what the hosted server reads
// (workers/atlas-mcp): the current release's split files, the private Live bucket, the recorder. Never a copy on this Mac.
// Opt-in test folders only: ATLAS_MCP_STORE=split:<folder> (split release files), ATLAS_MCP_DATA_DIR (route files).
const splitDir = process.env.ATLAS_MCP_STORE?.startsWith('split:') ? process.env.ATLAS_MCP_STORE.slice(6) : null;
const { folderReader } = await import('./folderReader');
const { splitStore } = await import('../shared/mcpSplitStore');
const { useCurrentRelease } = await import('./currentRelease');
const useCurrentData = async () => { if (!splitDir && !process.env.ATLAS_MCP_DATA_DIR) await useCurrentRelease({ straight: true }); };
if (splitDir) data.useStore(splitStore(folderReader(splitDir)));
else if (process.env.ATLAS_MCP_DATA_DIR) data.useStore((await import('./diskStore')).diskStore());
else await useCurrentData().catch(e => console.error(`${MCP_PRODUCT_NAME}: ${(e as Error).message}`));
// The Live tools read the private Live bucket, as the hosted server does (its MCP_LIVE binding), with the read-only keys.
{
  const { splitLiveReader, useLiveReader } = await import('./liveData');
  if (process.env.ATLAS_MCP_LIVE_DIR) useLiveReader(splitLiveReader(folderReader(process.env.ATLAS_MCP_LIVE_DIR)));
  else {
    const { privateBucket } = await import('../local-api/privateBucket');
    const LIVE_TTL_MS = 5 * 60_000;
    const liveCache = new Map<string, { at: number; value: unknown }>();
    useLiveReader(splitLiveReader(async key => {
      const hit = liveCache.get(key);
      if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.value;
      const text = await privateBucket().get(key);
      const value = text == null ? null : JSON.parse(text);
      liveCache.set(key, { at: Date.now(), value });
      return value;
    }));
  }
}
// route_now (CIV-1870) reads the Live recorder's snapshots (the hosted server adds it too).
// CIV-4212: route_now's vehicles for an agency whose Live map shows on the Mac only (Spokane), which the public cloud reader
// refuses: the local API's own read of the recorder's snapshots (local-api/live-vehicles.ts fromRecorder), on this Mac only.
{
  const { useLocalVehicles } = await import('./liveStopData');
  const { fromRecorder } = await import('../local-api/live-vehicles');
  const { agencyShows } = await import('../shared/agencyShows');
  useLocalVehicles(async slug => {
    if (!agencyShows(slug, 'liveMap')) return null;
    const res = await fromRecorder(slug);
    if (!res?.ok) return null;
    const body = (await res.json()) as { vehicles?: import('./liveStopData').LiveMapVehicle[] };
    return Array.isArray(body.vehicles) ? body.vehicles : null;
  });
}
const { useOnDemandBase } = await import('./onDemandTools');
// ATLAS_ON_DEMAND_BASE: read the on-demand zones from another bucket (ATLAS_ON_DEMAND_BETA=0: promoted services only).
if (process.env.ATLAS_ON_DEMAND_BASE) useOnDemandBase(process.env.ATLAS_ON_DEMAND_BASE, process.env.ATLAS_ON_DEMAND_BETA !== '0');
const { withMapLinkTags, mcpClientFrom } = await import('./toolHelpers');
// CIV-3192: the assistant that connected (initialize clientInfo), for the map links' utm_medium.
let client: import('./toolHelpers').McpClient = 'mcp';
// CIV-4222: every call is logged with the app's name and version from initialize.
const { callLogDir, cutError, recordCall } = await import('./localCallLog');
const { clientInfoFrom } = await import('../shared/mcpCallLog');
const callLog = callLogDir();
let clientInfo = clientInfoFrom(null);
// CIV-4239: the tools this server answers and lists, from the one list the hosted server uses too.
const { serverHandlers, SERVER_TOOLS: TOOLS } = await import('./serverTools');
const handlers: Record<string, (args: Args) => unknown | Promise<unknown>> = serverHandlers;

// CIV-3259: the server version carries this checkout's commit ("0.32.0+1a2b3c4"), and at start the Mac MCP says on stderr
// whether it runs the same MCP code as the hosted one. Never blocks start-up.
const { localBuild, hostedBuild, compareBuilds, versionLine, mcpCodeHash } = await import('./versionCheck');
const macBuild = localBuild();
// CIV-5498: the version carries the MCP code's own hash too, so a code change always moves it.
const macVersion = tools.stampedVersion(macBuild, mcpCodeHash());
void hostedBuild().then(h => console.error(`${MCP_PRODUCT_NAME} (Mac): ${versionLine(compareBuilds(macBuild, h))}`)).catch(() => {});

function reply(id: unknown, result: unknown) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function fail(id: unknown, code: number, message: string) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let msg: { id?: unknown; method?: string; params?: { name?: string; arguments?: Args; protocolVersion?: string; clientInfo?: { name?: string; version?: string } } };
  try { msg = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); continue; }
  const { id, method, params } = msg;
  if (id === undefined) continue; // notifications (initialized, cancelled) need no answer
  // CIV-3192: the assistant that connected, for the map links' utm_medium.
  // #1584: ATLAS_MCP_DROP_INSTRUCTIONS sends no instructions, to test what an app that drops them (the API connector) sees.
  if (method === 'initialize') { client = mcpClientFrom(params?.clientInfo?.name); clientInfo = clientInfoFrom(params?.clientInfo); reply(id, initializeResult(params?.protocolVersion, macVersion, process.env.ATLAS_MCP_DROP_INSTRUCTIONS ? "" : INSTRUCTIONS)); }
  else if (method === 'ping') reply(id, {});
  else if (method === 'tools/list') reply(id, { tools: TOOLS });
  else if (method === 'tools/call') {
    const handler = handlers[params?.name ?? ''];
    if (!handler) { fail(id, -32602, `Unknown tool ${params?.name}`); continue; }
    const started = Date.now();
    const { question_id: questionId, ...args } = params?.arguments ?? {};
    let outcome;
    try { await useCurrentData(); outcome = await runTool(async a => withMapLinkTags(await handler(a), client), params?.arguments ?? {}); }
    catch (e) { outcome = await runTool(() => { throw e; }, {}); }
    reply(id, toolCallResult(outcome));
    recordCall(callLog, { at: new Date().toISOString(), client: clientInfo.name, clientVersion: clientInfo.version, tool: params?.name ?? '', args, questionId: typeof questionId === 'string' && questionId.trim() ? questionId.trim().slice(0, 100) : null, ok: outcome.ok, ...(outcome.badInput ? { badInput: true } : {}), error: outcome.ok ? null : cutError(outcome.text), ms: Date.now() - started, serverVersion: macVersion });
  } else fail(id, -32601, `Method not found: ${method}`);
}
