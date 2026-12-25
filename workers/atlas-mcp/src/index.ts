/**
 * Atlas Studio MCP, hosted pilot (CIV-1840). A stateless Streamable HTTP MCP endpoint at /t/<token>/mcp serving the
 * published-data tools in mcp/tools.ts, read-only from the live release, with one private link per tester, a
 * fair-use limit and a log of every call (arguments, the question and its ID, the answer) that the tester can have deleted.
 *
 * It reads the same split files the local check reads (shared/mcpSplitStore.ts) from `<DATA_ORIGIN>/atlas/releases/<id>/mcp/`,
 * found through the release pointer the map reads, so it is never staler than the map.
 */
import { cloudLiveFiles, setLiveFilesSource } from '../../../local-api/liveFiles';
import * as data from '../../../mcp/atlasData';
import { INSTRUCTIONS, stampedVersion, LIVE_TOOLS } from '../../../mcp/tools';
import { withMapLinkTags, mcpClientFrom, MCP_CLIENTS, type McpClient } from '../../../mcp/toolHelpers';
import { serverHandlers as handlers, SERVER_TOOLS } from '../../../mcp/serverTools';

import { linkToken, tokenVia, type TokenVia } from './linkToken';
import { listRow } from './listRow';
import { deleteOldCalls } from './retention';
import { countBlockedCall, deleteOldBlocked } from './blockedCalls';
import { BUSY_LINKS_CRON, reportBusyLinks } from './busyLinks';
import { readUsage } from './usage';
import { readOverview } from './overview';
import { CALL_GROUPS_SINCE_SQL, CALL_GROUPS_SQL, callsSinceOf, LINK_APPS_SQL, b64url, clientInfoFrom, clientInfoOfSession, sessionClientSuffix, type McpClientInfo } from '../../../shared/mcpCallLog';
import { dailyCapFor, HAS_DAILY_CAP_SQL, minuteLimiter, overDailyCap } from './dailyCap';
import { deleteOldConnections, initializeInfo, instructionsHash, logConnection, logRefused, type RefusalReason } from './connections';
import { addressBlocked, addressHashOf, noteFailedAttempt } from './addressLimit';
import { DAY_MS, freeingCallOffset, freesUpAt, isRef, limitText, refOf, requestMoreUrl, retryAfterSeconds } from './limitMessage';
import { LinearClient } from '../../../shared/linearClient';
import { deleteAnsweredEmails, parseRequest, REQUEST_MORE_COPY, REQUEST_MORE_TOOL, REQUEST_MORE_TOOL_NAME, requestPage, requestToolText, submitRequest, type RequestLink } from './requestMore';
import { MCP_PILOT_ORIGIN, MCP_USAGE_LOG_LIMIT, mcpTesterLink } from '../../../shared/mcpTesters';
import { linkTokenOf, rowsOf } from './linkRecords';
import { bucketText } from '../../bucketReaders';
import { countedCall, isInternalCheckFor, isMcpLinkKind, mcpDataKindsOf, mcpLinkExpired, mcpLinkExpiresAt, MCP_LINK_EXPIRED_MESSAGE, MCP_LINK_EXPIRY_DAYS_DEFAULT, MCP_AGENCY_CALLS_SHOWN, EXTERNAL_QUESTIONS_SQL, MCP_EXTERNAL_QUESTIONS_SHOWN, offsetOf, limitOf, externalQuestionPage, MCP_LINK_KIND_AGENCY, MCP_LINK_KIND_DEFAULT, MCP_LINK_KIND_KEPT, MCP_LINK_NAME, MCP_LINK_NAME_ERROR, MCP_ROW_CITY_MAX } from '../../../shared/mcpLinks';
import { MCP_READER_FEATURES, jsonOrNull, packAware, splitStore, splitUrl, urlReader } from '../../../shared/mcpSplitStore';
import { checkMcpRelease, noReleaseMessage } from '../../../shared/mcpRelease';
import { ACCEPTED_RELEASE_VERSIONS } from '../../../shared/artifactSchema';
import { MCP_POINTER_RECHECK_MS } from '../../../shared/rules/limits';
import { initializeResult, runTool, toolCallResult } from '../../../mcp/rpc';
import { splitLiveReader, useLiveReader } from '../../../mcp/liveData';
import { AsyncLocalStorage } from 'node:async_hooks';
import { linkLiveSlugs, requestLiveExtra, useRequestLiveSlugs } from '../../../shared/liveAccess';
import { bucketNowSource, useNowSource } from '../../../mcp/liveNowData';
import { useLiveStopFetch } from '../../../mcp/liveStopData';
import { WORKER_HEALTH_PATH, MCP_ADMIN_PATH, MCP_MORE_PATH_PATTERN, hideMcpTesterToken } from '../../../shared/rules/paths';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_LOGGED_RESULT = 1_500_000; // D1 rows top out at 2 MB
/** The pointer recheck the local MCP server uses too (mcp/currentRelease.ts). */
const POINTER_TTL_SECONDS = MCP_POINTER_RECHECK_MS / 1000;

const json = (body: unknown, status = 200, headers: HeadersInit = {}) => Response.json(body, { status, headers });
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/** The calls table's insert, from its columns: a tool call's row (with bad_input), and a request for more use's (without). */
const CALL_COLUMNS = ['at', 'tester', 'tool', 'args', 'question', 'question_id', 'ok', 'bad_input', 'result', 'ms', 'release_id', 'client_name', 'client_version', 'server_version', 'result_chars', 'cold', 'colo', 'internal_check', 'token_via'];
const insertCallSql = (columns: readonly string[]) => `INSERT INTO calls (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
const INSERT_TOOL_CALL = insertCallSql(CALL_COLUMNS);
const INSERT_REQUEST_CALL = insertCallSql(CALL_COLUMNS.filter(c => c !== 'bad_input'));
/** The question as logged: the first 2000 characters, or none when it isn't text. */
const questionText = (question: unknown) => (typeof question === 'string' ? question.slice(0, 2000) : null);
/** #1706: the question ID as logged: trimmed and cut to 100 characters; a blank or missing one is stored as none. */
const questionIdOf = (questionId: unknown) => (typeof questionId === 'string' && questionId.trim() ? questionId.trim().slice(0, 100) : null);
/** The start of a link's 24-hour window: the daily cap counts the calls since. */
const dayAgo = () => new Date(Date.now() - DAY_MS).toISOString();
/** A link's calls in the last 24 hours, as a column of a testers (t) query; one `?` for dayAgo(). */
const CALLS_USED = `(SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND c.at >= ? AND ${countedCall()}) AS used`;
/** The same, read only where the link has a daily limit; 0 on an unlimited link (CIV-7286). */
const CALLS_USED_IF_CAPPED = CALLS_USED.replace(/^(.*) AS used$/, `CASE WHEN ${HAS_DAILY_CAP_SQL} THEN $1 ELSE 0 END AS used`);
/** A ?limit= on an admin log read: the number asked for (else `fallback`), held to 1 to MCP_USAGE_LOG_LIMIT. */
const limitParam = (url: URL, fallback: number) => limitOf(url.searchParams.get('limit'), fallback, MCP_USAGE_LOG_LIMIT);

/** Compares two secrets without leaking where they differ: their SHA-256 digests have equal length, so every byte is always visited. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// The release the tools read now. One per isolate: a new release id swaps the store (and clears its caches).
// CIV-4852: `stamp` is the MCP manifest's build time; the daily deploy rebuilds a live release's files in place, so a new stamp swaps the store (its memo would otherwise hold the old files until the isolate is recycled).
let activeRelease: { id: string; checkedAt: number; stamp?: string } | null = null;

/** Test deployments only (wrangler.pilot-test.jsonc): the split files ship inside the Worker as static assets, for a first test with nothing uploaded to R2. */
type TestEnv = Env & { /** CIV-4354: files requests for more use (wrangler secret). */ LINEAR_API_KEY_MCP_REQUESTS?: string; /** CIV-4354: the request tool's and form's own small rate limit (wrangler.jsonc). */ REQUEST_MORE_LIMIT?: RateLimit; /** CIV-7286: Internal links' own limit a minute (wrangler.jsonc). */ INTERNAL_LIMIT?: RateLimit; ASSETS?: Fetcher; DATA_FROM_ASSETS?: string; BUILD_SHA?: string; /** CIV-5498: the deployed MCP code's hash (mcp/code-hash.ts, set with --var). */ CODE_HASH?: string; /** CIV-5773: the version the daily deploy gave this code (deployVersion.ts); the repo version when not set. */ MCP_VERSION?: string; MCP_LIVE?: R2Bucket; MCP_LIVE_ARCHIVE?: R2Bucket; ATLAS_DATA?: R2Bucket; LIVE_READ?: Fetcher; /** CIV-5878: atlas-live-read's MacLiveRead entrypoint, called only for a link that opens a Mac-only Live agency. */ LIVE_READ_MAC?: Fetcher };

/**
 * The Live tools read the private bucket (CIV-1860; mcp/releaseLivePrivate.ts writes it daily), with a short
 * per-isolate cache so a conversation's calls don't re-read the same few-KB files. Without the binding they read Live's
 * public TTC files instead.
 */
const LIVE_TTL_MS = 5 * 60_000;
let liveBucket: R2Bucket | undefined;
const liveCache = new Map<string, { at: number; value: unknown }>();
let archiveBucket: R2Bucket | undefined;
let liveRead: Fetcher | undefined;
let liveReadMac: Fetcher | undefined;
/**
 * CIV-5878: the Mac-only Live agencies this request's link opens (its own link_rows), for every Live check made while
 * its tool runs; every other request reads none.
 */
const linkLive = new AsyncLocalStorage<readonly string[]>();
useRequestLiveSlugs(() => linkLive.getStore() ?? []);
function useLiveBucket(env: TestEnv): void {
  // route_now (CIV-1870): the recorder's last half hour, from the Live archive bucket, read only.
  // CIV-5878: a request whose link opens a Mac-only Live agency asks the reader's MacLiveRead entrypoint; every other the public one.
  if (env.LIVE_READ && (env.LIVE_READ !== liveRead || env.LIVE_READ_MAC !== liveReadMac)) {
    liveRead = env.LIVE_READ; liveReadMac = env.LIVE_READ_MAC;
    const f = liveRead, mac = liveReadMac;
    useLiveStopFetch((url, init) => (mac && requestLiveExtra().length ? mac : f).fetch(url, init));
  }
  if (env.MCP_LIVE_ARCHIVE && env.MCP_LIVE_ARCHIVE !== archiveBucket) { archiveBucket = env.MCP_LIVE_ARCHIVE; useNowSource(bucketNowSource(archiveBucket)); }
  if (!env.MCP_LIVE || env.MCP_LIVE === liveBucket) return;
  liveBucket = env.MCP_LIVE;
  liveCache.clear();
  // CIV-3173: route_now reads each route's Live analysis (the Live card's file) from the same private bucket, as atlas-live-read does.
  setLiveFilesSource(cloudLiveFiles(bucketText(liveBucket)));
  useLiveReader(splitLiveReader(async key => {
    const hit = liveCache.get(key);
    if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.value;
    const obj = await liveBucket!.get(key);
    const value = obj ? await obj.json() : null;
    liveCache.set(key, { at: Date.now(), value });
    return value;
  }));
}

/**
 * CIV-3165: the release files through the Worker's R2 binding to the public data bucket (ATLAS_DATA), read only, so the
 * site's bot protection never stands between the MCP and its data (a caller from a data centre made the public URL answer
 * 403). A URL under DATA_ORIGIN maps to the bucket key of the same path. Without the binding, the public URL is fetched.
 */
export function bucketGet(bucket: R2Bucket): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    // CIV-3310 (#1999): splitUrl encodes each part of the path once more for servers that decode it (a route key's file is
    // rows/Weekday/id%3ATL-3.json); the bucket doesn't, so the key is the path decoded once. Undecoded, every route keyed
    // by id (TransLink's Expo Line, all of Clemson's) read nothing and route_frequency said "No route data".
    const key = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent).join('/');
    // CIV-6370 fix 3: a packed file is one byte range of its pack (urlReader sends Range: bytes=a-b).
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '');
    if (range) {
      const offset = Number(range[1]), length = Number(range[2]) - offset + 1;
      const part = await bucket.get(key, { range: { offset, length } });
      return part ? new Response(part.body, { status: 206, headers: { 'content-type': 'application/octet-stream' } }) : new Response(null, { status: 404 });
    }
    const obj = await bucket.get(key);
    return obj ? new Response(obj.body, { headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 404 });
  }) as typeof fetch;
}

async function useCurrentRelease(env: TestEnv): Promise<string> {
  if (env.ASSETS && env.DATA_FROM_ASSETS) {
    const assets = env.ASSETS;
    if (activeRelease?.id !== 'bundled') {
      data.useStore(splitStore(packAware(async path => jsonOrNull(await assets.fetch(splitUrl('https://assets.invalid', path)), path), async (path, offset, length) => {
        const res = await assets.fetch(splitUrl('https://assets.invalid', path));
        if (res.status === 404) return null;
        return new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()).subarray(offset, offset + length));
      })));
      activeRelease = { id: 'bundled', checkedAt: Date.now() };
    }
    return 'bundled';
  }
  if (env.MCP_DATA_BASE) {
    // Local testing: a folder served over HTTP stands in for the release.
    if (activeRelease?.id !== 'local') { data.useStore(splitStore(urlReader(env.MCP_DATA_BASE))); activeRelease = { id: 'local', checkedAt: Date.now() }; }
    return 'local';
  }
  const now = Date.now();
  if (activeRelease && now - activeRelease.checkedAt < POINTER_TTL_SECONDS * 1000) return activeRelease.id;
  // shared/mcpRelease.ts: the pointer, then the release's manifest (the same check the local server makes).
  const get = env.ATLAS_DATA ? bucketGet(env.ATLAS_DATA) : fetch;
  const check = await checkMcpRelease(env.DATA_ORIGIN, { cf: { cacheTtl: POINTER_TTL_SECONDS, cacheEverything: true } }, get);
  if (activeRelease?.id !== check.releaseId || (check.kind === 'ready' && check.builtAt !== activeRelease.stamp)) {
    // A new release counts only once its MCP files are up (the pointer can move before they are uploaded): until then the
    // release already loaded keeps answering. With none loaded yet there is nothing to answer from. A release this code
    // can't read (CIV-3019) is never loaded, as the map never loads it.
    if (check.kind !== 'ready') {
      if (activeRelease) { activeRelease = { ...activeRelease, checkedAt: now }; return activeRelease.id; }
      throw new Error(noReleaseMessage(check));
    }
    // Files of one release never change, so they cache for a long time at the edge.
    data.useStore(splitStore(urlReader(check.base, { cf: { cacheTtl: 86_400, cacheEverything: true } }, get)));
  }
  activeRelease = { id: check.releaseId, checkedAt: now, stamp: check.kind === 'ready' ? check.builtAt : undefined };
  return check.releaseId;
}

/** A tester behind a link, with their calls in the last 24 hours. */
type Tester = { name: string; used: number; /** CIV-5878: the Mac-only Live agencies its own rows open (linkLiveSlugs). */ liveSlugs: string[]; dailyCap: number | null; /** CIV-4347: Internal links skip the daily cap. */ kind: string | null; /** CIV-4992: when the link stops working, or null. */ expiresAt: string | null; /** CIV-4354: the link's reference for the request-more form. */ ref: string };

type JsonRpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { name?: string; arguments?: Record<string, unknown>; protocolVersion?: string; clientInfo?: { name?: string } } };

/**
 * CIV-3192: the assistant is named only in initialize (clientInfo), and this server keeps no sessions, so the session id it
 * hands back starts with the assistant ("claude-…"); every later request carries that id, and its map links are tagged by it.
 */
const SESSION_HEADER = 'Mcp-Session-Id';
// CIV-4222: the app's name and version follow a dot, for the call log (shared/mcpCallLog.ts).
export const sessionIdFor = (client: McpClient, info: McpClientInfo = { name: null, version: null }) => `${client}-${b64url(crypto.getRandomValues(new Uint8Array(12)))}${sessionClientSuffix(info)}`;
export function clientOfSession(id: string | null): McpClient {
  const prefix = id?.split('-')[0] ?? '';
  return (MCP_CLIENTS as readonly string[]).includes(prefix) ? prefix as McpClient : 'mcp';
}
const rpcResult = (id: unknown, result: unknown) => json({ jsonrpc: '2.0', id, result });
const rpcError = (id: unknown, code: number, message: string, status = 200) => json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);

async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return null;
  const text = await request.text();
  return text.length > MAX_BODY_BYTES ? null : text;
}

async function handleMcp(request: Request, env: TestEnv, ctx: ExecutionContext, tester: Tester, run: CallRun): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Use POST for MCP requests.' }, 405, { Allow: 'POST' });
  const text = await readBody(request);
  if (text == null) return rpcError(null, -32600, 'Request too large.', 413);
  let msg: JsonRpc;
  try { msg = JSON.parse(text); } catch { return rpcError(null, -32700, 'Parse error', 400); }
  if (Array.isArray(msg) || typeof msg !== 'object' || msg === null) return rpcError(null, -32600, 'Send one JSON-RPC message per request.', 400);
  const { id, method, params } = msg;
  if (id === undefined) return new Response(null, { status: 202 }); // notifications need no answer
  switch (method) {
    case 'initialize': {
      const res = rpcResult(id, initializeResult(params?.protocolVersion, stampedVersion(env.BUILD_SHA, env.CODE_HASH, env.MCP_VERSION), INSTRUCTIONS));
      res.headers.set(SESSION_HEADER, sessionIdFor(mcpClientFrom(params?.clientInfo?.name), clientInfoFrom(params?.clientInfo)));
      // CIV-5464: who connected, with which app, and which instructions they were sent.
      ctx.waitUntil(instructionsHash(INSTRUCTIONS).then(h => logConnection(env.DB, { tester: tester.name, event: 'initialize', client: clientInfoFrom(params?.clientInfo),
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion.slice(0, 40) : null, instructionsHash: h, serverVersion: stampedVersion(env.BUILD_SHA, null, env.MCP_VERSION) })));
      return res;
    }
    case 'ping': return rpcResult(id, {});
    // CIV-4354: the hosted server adds the request tool (the Mac's own server has no limit to ask past).
    case 'tools/list': return rpcResult(id, { tools: [...SERVER_TOOLS.filter(t => served(t.name, env)), REQUEST_MORE_TOOL] });
    case 'tools/call': {
      useLiveBucket(env);
      const session = request.headers.get(SESSION_HEADER);
      return callTool(id, params ?? {}, env, ctx, tester, clientOfSession(session), clientInfoOfSession(session), run);
    }
    default: return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

/**
 * CIV-5465: where and how a request ran, for its call row: cold is 1 on the first request this Worker instance served
 * (its ms includes start-up), colo the Cloudflare data centre that answered.
 */
/** CIV-5974: `check` is 1 for a check call on an Internal link (MCP_CHECK_HEADER, isInternalCheckFor), logged apart and never counted; fetch sets it once the link is known. */
interface CallRun { cold: 0 | 1; colo: string | null; check: 0 | 1; /** CIV-5856: how the link's token arrived, never the token. */ via: TokenVia }
let servedBefore = false;
function callRunOf(request: Request): CallRun {
  const cold = servedBefore ? 0 : 1;
  servedBefore = true;
  const colo = (request as Request & { cf?: { colo?: unknown } }).cf?.colo;
  return { cold, colo: typeof colo === 'string' ? colo.slice(0, 10) : null, check: 0, via: tokenVia(request, new URL(request.url)) };
}

/** Live tools show on the hosted server where the LIVE_TOOLS var is "on" (CIV-1860; Ryan, 2026-11-21: "turn on live vehicles for cloud too"). */
const served = (name: string, env: object) => !LIVE_TOOLS.includes(name) || (env as { LIVE_TOOLS?: string }).LIVE_TOOLS === 'on';

async function callTool(id: unknown, params: NonNullable<JsonRpc['params']>, env: TestEnv, ctx: ExecutionContext, tester: Tester, client: McpClient, info: McpClientInfo, run: CallRun): Promise<Response> {
  const name = params.name ?? '';
  // CIV-4354: asking for more works past the daily cap, so it skips it, with its own small rate limit instead.
  if (name === REQUEST_MORE_TOOL_NAME) return callRequestTool(id, params.arguments ?? {}, env, ctx, tester, info, run);
  const handler = served(name, env) ? handlers[name] : undefined;
  if (!handler) return rpcError(id, -32602, `Unknown tool ${name}`);
  const { success } = await minuteLimiter(tester.kind, env).limit({ key: tester.name });
  // Said as a tool result, not a bare HTTP error, so the assistant can tell the person plainly.
  const limited = (message: string, retryAfter: string) => json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: message }], isError: true } }, 200, { 'Retry-After': retryAfter });
  // CIV-5453: every lookup turned away counts toward its link's blocked minute (blocked_calls), the limit or the cap.
  const blocked = () => ctx.waitUntil(countBlockedCall(env.DB, tester.name));
  if (!success) { blocked(); return limited('Too many requests in a short time. Wait a minute and try again.', '60'); }
  // CIV-4347: Internal links skip the daily cap (the limit a minute above still holds).
  if (overDailyCap(tester, env)) {
    const cap = dailyCapFor(tester.dailyCap, env);
    // CIV-4354: how long until it can be used again (the counted call whose ageing out brings the count under the cap),
    // the request tool, and the page as the fallback.
    const freeAt = await freeingCallTime(env.DB, tester.name, freeingCallOffset(tester.used, cap));
    blocked();
    return limited(limitText(freeAt, requestMoreUrl(tester.ref)), retryAfterSeconds(freeAt));
  }

  const { question, question_id: questionId, ...args } = params.arguments ?? {};
  const started = Date.now();
  let releaseId: string | null = null;
  const outcome = await linkLive.run(tester.liveSlugs, () => runTool(async a => { releaseId = await useCurrentRelease(env); return withMapLinkTags(await handler(a), client); }, args));
  const { ok, text } = outcome;
  const ms = Date.now() - started;
  const logged = text.length > MAX_LOGGED_RESULT ? `${text.slice(0, MAX_LOGGED_RESULT)}\n[cut: the answer was ${text.length} characters]` : text;
  ctx.waitUntil(env.DB.prepare(INSERT_TOOL_CALL)
    .bind(new Date().toISOString(), tester.name, name, JSON.stringify(args), questionText(question), questionIdOf(questionId), ok ? 1 : 0, outcome.badInput ? 1 : 0, logged, ms, releaseId, info.name, info.version, stampedVersion(env.BUILD_SHA, env.CODE_HASH, env.MCP_VERSION), text.length, run.cold, run.colo, run.check, run.via).run());
  return rpcResult(id, toolCallResult(outcome));
}

/** CIV-4354: a request for more use goes past the daily cap but through its own rate limit (the form shares it). */
const requestAllowed = async (env: TestEnv, name: string) => (await (env.REQUEST_MORE_LIMIT ?? env.TESTER_LIMIT).limit({ key: `more:${name}` })).success;

/** CIV-4354: the request_more_use tool. Files the same Linear request as the form; logged like any call, without the email. */
async function callRequestTool(id: unknown, raw: Record<string, unknown>, env: TestEnv, ctx: ExecutionContext, tester: Tester, info: McpClientInfo, run: CallRun): Promise<Response> {
  const { question, question_id: questionId, ...args } = raw;
  const started = Date.now();
  const formUrl = requestMoreUrl(tester.ref);
  const link: RequestLink = { name: tester.name, cap: dailyCapFor(tester.dailyCap, env), used: tester.used };
  const asked = parseRequest(k => args[k], 'tool');
  const outcome = !asked ? 'invalid' : !(await requestAllowed(env, tester.name)) ? 'busy' : await submitRequest(env.LINEAR_API_KEY_MCP_REQUESTS, link, asked);
  const ok = outcome === 'filed' || outcome === 'already';
  const text = requestToolText(outcome, formUrl);
  const loggedArgs = { ...args, ...(typeof args.contact === 'string' && args.contact ? { contact: '(given)' } : {}) };
  ctx.waitUntil(env.DB.prepare(INSERT_REQUEST_CALL)
    .bind(new Date().toISOString(), tester.name, REQUEST_MORE_TOOL_NAME, JSON.stringify(loggedArgs), questionText(question), questionIdOf(questionId), ok ? 1 : 0, text, Date.now() - started, null, info.name, info.version, stampedVersion(env.BUILD_SHA, env.CODE_HASH, env.MCP_VERSION), text.length, run.cold, run.colo, run.check, run.via).run());
  return rpcResult(id, toolCallResult({ ok, text }));
}

/** When the counted call `offset` places after the oldest stops counting, or null when it can't be read. */
async function freeingCallTime(db: D1Database, name: string, offset: number): Promise<Date | null> {
  const since = dayAgo();
  const row = await db.prepare(`SELECT at FROM calls WHERE tester = ? AND at >= ? AND ${countedCall('')} ORDER BY at LIMIT 1 OFFSET ?`).bind(name, since, offset).first<{ at: string }>();
  return row ? freesUpAt(row.at) : null;
}

/** CIV-5878: a link's rows as testerFor reads them (a JSON list of {city, kinds}, kinds itself stored as JSON text); [] when unreadable. */
export function rowsOfLink(text: string | null): Array<{ city: string; kinds: string[] }> {
  try {
    const rows = JSON.parse(text ?? '[]') as Array<{ city?: unknown; kinds?: unknown }>;
    return rows.map(r => ({ city: String(r.city ?? ''), kinds: (() => { try { const k = typeof r.kinds === 'string' ? JSON.parse(r.kinds) : r.kinds; return Array.isArray(k) ? k.map(String) : []; } catch { return []; } })() }));
  } catch { return []; }
}

/** The tester behind a link's token, or null (unknown or revoked). */
async function testerFor(token: string, env: Env): Promise<Tester | null> {
  // One round trip: who the link belongs to, and how many calls they made in the last 24 hours (the daily cap reads it).
  const since = dayAgo();
  const hash = await sha256(token);
  // CIV-5878: with the link's own rows, whose Live kinds may open a Mac-only Live agency for this link alone.
  const row = await env.DB.prepare(`SELECT t.name, t.kind, t.daily_cap, t.expires_at, ${CALLS_USED_IF_CAPPED}, (SELECT json_group_array(json_object('city', r.city, 'kinds', r.kinds)) FROM link_rows r WHERE r.tester = t.name) AS link_rows FROM testers t WHERE t.token_hash = ? AND t.revoked_at IS NULL`).bind(since, hash).first<{ name: string; kind: string | null; used: number; daily_cap: number | null ; expires_at: string | null; link_rows: string | null }>();
  return row ? { name: row.name, used: row.used, liveSlugs: linkLiveSlugs(rowsOfLink(row.link_rows)), dailyCap: row.daily_cap, kind: row.kind, expiresAt: row.expires_at ?? null, ref: refOf(hash) } : null;
}

/**
 * CIV-4354: the "Ask for more Atlas Studio use" page (GET) and sending it (POST), found by the link's reference. It files
 * the same Linear request as the request tool; nothing here changes a cap.
 */
async function handleRequestMore(request: Request, env: TestEnv, ref: string): Promise<Response> {
  const C = REQUEST_MORE_COPY;
  if (!isRef(ref)) return requestPage({ message: C.unknown, status: 404 });
  const since = dayAgo();
  const row = await env.DB.prepare(`SELECT t.name, t.daily_cap, ${CALLS_USED} FROM testers t WHERE substr(t.token_hash, 1, ?) = ? AND t.revoked_at IS NULL`).bind(since, ref.length, ref).first<{ name: string; used: number; daily_cap: number | null }>();
  if (!row) return requestPage({ message: C.unknown, status: 404 });
  if (request.method === 'GET') return requestPage();
  if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405, { Allow: 'GET, POST' });
  if (!(await requestAllowed(env, row.name))) return requestPage({ message: C.failed, status: 429 });
  const form = await request.formData().catch(() => null);
  const asked = form ? parseRequest(k => form.get(k), 'form') : null;
  if (!asked) return requestPage({ message: C.invalid, status: 400 });
  const outcome = await submitRequest(env.LINEAR_API_KEY_MCP_REQUESTS, { name: row.name, cap: dailyCapFor(row.daily_cap, env), used: row.used }, asked);
  if (outcome === 'failed') return requestPage({ message: C.failed, status: env.LINEAR_API_KEY_MCP_REQUESTS ? 502 : 503 });
  return requestPage({ message: outcome === 'filed' ? C.sent : C.already });
}

/** A link's own daily cap: a whole number of calls above 0, or null for the shared DAILY_CALL_CAP. */
const capOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 1_000_000 ? v : null);

async function handleAdmin(request: Request, env: Env, url: URL): Promise<Response> {
  // The token is checked first, so a good sign-in always works; a wrong one is refused.
  const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!env.ADMIN_TOKEN || !(await sameSecret(given, env.ADMIN_TOKEN))) return json({ error: 'Unauthorized' }, 401);
  const parts = url.pathname.split('/').filter(Boolean); // admin, testers, <name>, <what>, <row id>
  const [, area, rawName, what, rawId] = parts;
  const name = rawName ? decodeURIComponent(rawName) : null;
  if (area === 'usage' && !rawName && request.method === 'GET') return json(await readUsage(env.DB));
  // CIV-5591: the MCP Analytics page's key figures.
  if (area === 'overview' && !rawName && request.method === 'GET') return json(await readOverview(env.DB));
  // CIV-4222: every call's totals per app and tool, for the MCP page.
  // CIV-5978: `?since=<ISO time>` for the tools chart's day window, echoed so the page knows the totals cover it.
  if (area === 'calls' && !rawName && request.method === 'GET') {
    const since = callsSinceOf(url.searchParams.get('since'));
    const rows = since ? await env.DB.prepare(CALL_GROUPS_SINCE_SQL).bind(since).all() : await env.DB.prepare(CALL_GROUPS_SQL).all();
    return json({ groups: rows.results, ...(since ? { since } : {}) });
  }
  // CIV-4237: the Agency links' latest calls, each with its question, tool and answer, for the MCP page's Agency list.
  if (area === 'agency-calls' && !rawName && request.method === 'GET') {
    const limit = limitParam(url, MCP_AGENCY_CALLS_SHOWN);
    const rows = await env.DB.prepare(`SELECT c.id, c.at, c.tester, c.tool, c.question, c.ok, c.result FROM calls c JOIN testers t ON t.name = c.tester WHERE ${countedCall()} AND t.kind = ? ORDER BY c.id DESC LIMIT ?`).bind(MCP_LINK_KIND_AGENCY, limit).all();
    return json({ calls: rows.results });
  }
  // CIV-5775: the questions External links asked, for MCP Analytics. CIV-5772: a page at a time (?offset=), with whether
  // older ones follow, so the Questions page can list every one without one unbounded answer.
  if (area === 'questions' && !rawName && request.method === 'GET') {
    const limit = limitParam(url, MCP_EXTERNAL_QUESTIONS_SHOWN);
    const rows = (await env.DB.prepare(EXTERNAL_QUESTIONS_SQL).bind(limit + 1, offsetOf(url.searchParams.get('offset'))).all()).results;
    return json(externalQuestionPage(rows, limit));
  }
  if (area !== 'testers') return json({ error: 'Not found' }, 404);

  if (!name && request.method === 'GET') {
    // CIV-2063: calls in the last 7 days too, for the internal MCP page. Questions count the distinct question IDs the
    // assistant sent (Ryan, 2026-11-22); calls with no ID aren't counted as questions.
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    // A question is an ID on one day (#1709): assistants' made-up IDs can repeat across chats, and the question text can't
    // break the tie because it changes between the calls for one question. A blank ID is no question (#1706).
    // CIV-4237: each link's kind and rows; an Internal link's full link, which only this admin route returns.
    const rows = await env.DB.prepare(`SELECT t.name, t.created_at, t.revoked_at, t.kind, CASE WHEN t.kind = ? THEN t.full_link END AS full_link, t.daily_cap, t.expires_at, t.automated, (SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND ${countedCall()}) AS calls, (SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND c.at >= ? AND ${countedCall()}) AS calls_7d, (SELECT COUNT(DISTINCT NULLIF(TRIM(c.question_id), '') || char(31) || substr(c.at, 1, 10)) FROM calls c WHERE c.tester = t.name AND ${countedCall()}) AS questions, (SELECT COUNT(DISTINCT NULLIF(TRIM(c.question_id), '') || char(31) || substr(c.at, 1, 10)) FROM calls c WHERE c.tester = t.name AND c.at >= ? AND ${countedCall()}) AS questions_7d FROM testers t ORDER BY t.created_at`).bind(MCP_LINK_KIND_KEPT, weekAgo, weekAgo).all();
    const linkRows = await env.DB.prepare('SELECT id, tester, city, kinds FROM link_rows ORDER BY id').all<{ id: number; tester: string; city: string; kinds: string }>();
    // CIV-5529 (Ryan: "for each mcp url can we track where ppl use it"): each link's calls per app, from the calls already logged.
    const linkApps = await env.DB.prepare(LINK_APPS_SQL).all<{ tester: string; client: string | null; calls: number }>();
    // A helper printed three Internal links reading this list (2026-12-10); they were rotated. Full links now come back only
    // when asked for (?links=1, which Studio's MCP page sends), so a plain read of the list never shows a token.
    const withLinks = url.searchParams.get('links') === '1';
    // CIV-5323: automated as true or false (D1 stores 0 or 1).
    return json({ testers: rows.results.map(t => ({ ...listRow(t, withLinks), automated: t.automated === 1, rows: rowsOf(linkRows.results, String(t.name)), apps: linkApps.results.filter(a => a.tester === t.name).map(a => ({ client: a.client, calls: a.calls })) })) });
  }
  if (!name && request.method === 'POST') {
    const body = await request.json<{ name?: string; kind?: string; dailyCap?: number | null; expiresDays?: number | null }>().catch(() => ({} as { name?: string; kind?: string; dailyCap?: number | null; expiresDays?: number | null }));
    const who = String(body.name ?? '').trim();
    if (!MCP_LINK_NAME.test(who)) return json({ error: MCP_LINK_NAME_ERROR }, 400);
    const kind = body.kind === undefined ? MCP_LINK_KIND_DEFAULT : body.kind;
    if (!isMcpLinkKind(kind)) return json({ error: 'Unknown link kind.' }, 400);
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    // CIV-4245: the link is built on the shared address, whichever address the admin call came in on (wrangler dev keeps its own).
    const linkOrigin = url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? url.origin : MCP_PILOT_ORIGIN;
    const link = mcpTesterLink(token, linkOrigin);
    try {
      // CIV-4237: the kind sets how long the link's calls are kept; only an Internal link's full link is stored.
      // CIV-4992: its expiry, from the days the page sent, else the kind's default (30 days for External and Agency, none for Internal).
      const made = new Date();
      const days = body.expiresDays === undefined ? MCP_LINK_EXPIRY_DAYS_DEFAULT[kind] : body.expiresDays;
      await env.DB.prepare('INSERT INTO testers (name, token_hash, created_at, kind, full_link, daily_cap, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(who, await sha256(token), made.toISOString(), kind, kind === MCP_LINK_KIND_KEPT ? link : null, capOf(body.dailyCap), mcpLinkExpiresAt(made, typeof days === 'number' ? days : null)).run();
    } catch { return json({ error: `A link named "${who}" already exists.` }, 409); }
    // An Agency or Tester link is shown once: only its hash is kept.
    return json({ name: who, link: mcpTesterLink(token, linkOrigin), note: 'Shown once unless the link is Internal. Revoke with POST /admin/testers/<name>/revoke.' }, 201);
  }
  // CIV-4222, CIV-4237: a link's own settings (kind, daily cap, an Internal link's full link), set on the MCP page. Only the
  // fields sent change. A link that stops being Internal loses its stored link; a full link is kept only when it is this
  // link's (its token matches the stored hash).
  if (name && what === 'settings' && request.method === 'POST') {
    const body = await request.json<{ kind?: string; dailyCap?: number | null; link?: string; automated?: boolean }>().catch(() => ({} as { kind?: string; dailyCap?: number | null; link?: string; automated?: boolean }));
    const sets: string[] = [], values: unknown[] = [];
    if (body.kind !== undefined) {
      if (!isMcpLinkKind(body.kind)) return json({ error: 'Unknown link kind.' }, 400);
      sets.push('kind = ?'); values.push(body.kind);
      if (body.kind !== MCP_LINK_KIND_KEPT) sets.push('full_link = NULL');
    }
    if ('dailyCap' in body) { sets.push('daily_cap = ?'); values.push(capOf(body.dailyCap)); }
    // CIV-5323: a link a script uses, marked from the MCP page's toggle.
    if (body.automated !== undefined) {
      if (typeof body.automated !== 'boolean') return json({ error: 'automated is true or false.' }, 400);
      sets.push('automated = ?'); values.push(body.automated ? 1 : 0);
    }
    if (typeof body.link === 'string') {
      const current = await env.DB.prepare('SELECT kind, token_hash FROM testers WHERE name = ?').bind(name).first<{ kind: string; token_hash: string }>();
      if (!current) return json({ error: 'Not found' }, 404);
      if ((body.kind ?? current.kind) !== MCP_LINK_KIND_KEPT) return json({ error: `Only ${MCP_LINK_KIND_KEPT} links keep their full link.` }, 400);
      const token = linkTokenOf(body.link.trim(), url.origin);
      if (!token || (await sha256(token)) !== current.token_hash) return json({ error: 'That isn’t this link.' }, 400);
      sets.push('full_link = ?'); values.push(body.link.trim());
    }
    if (!sets.length) return json({ error: 'Send kind, dailyCap, automated and/or link.' }, 400);
    const r = await env.DB.prepare(`UPDATE testers SET ${sets.join(', ')} WHERE name = ?`).bind(...values, name).run();
    return json({ updated: r.meta.changes > 0 });
  }
  // CIV-4237: a new name for a link, moving its past calls and its rows with it in one batch (D1 runs a batch as one
  // transaction), so its history stays whole.
  if (name && what === 'rename' && request.method === 'POST') {
    const body = await request.json<{ to?: string }>().catch(() => ({} as { to?: string }));
    const to = String(body.to ?? '').trim();
    if (!MCP_LINK_NAME.test(to)) return json({ error: MCP_LINK_NAME_ERROR }, 400);
    if (to === name) return json({ renamed: false });
    if (await env.DB.prepare('SELECT 1 FROM testers WHERE name = ?').bind(to).first()) return json({ error: `A link named "${to}" already exists.` }, 409);
    const [tester, calls] = await env.DB.batch([
      env.DB.prepare('UPDATE testers SET name = ? WHERE name = ?').bind(to, name),
      env.DB.prepare('UPDATE calls SET tester = ? WHERE tester = ?').bind(to, name),
      env.DB.prepare('UPDATE link_rows SET tester = ? WHERE tester = ?').bind(to, name),
    ]);
    return json({ renamed: tester.meta.changes > 0, movedCalls: calls.meta.changes });
  }
  // CIV-4237: a link's rows, one city each with the data kinds it opens there.
  if (name && what === 'rows' && !rawId && request.method === 'POST') {
    const body = await request.json<{ city?: string; kinds?: unknown }>().catch(() => ({} as { city?: string; kinds?: unknown }));
    const city = String(body.city ?? '').trim();
    const kinds = mcpDataKindsOf(body.kinds);
    if (!city || city.length > MCP_ROW_CITY_MAX || !kinds.length) return json({ error: 'Give a city and at least one kind of data.' }, 400);
    if (!(await env.DB.prepare('SELECT 1 FROM testers WHERE name = ?').bind(name).first())) return json({ error: 'Not found' }, 404);
    const r = await env.DB.prepare('INSERT INTO link_rows (tester, city, kinds, created_at) VALUES (?, ?, ?, ?)').bind(name, city, JSON.stringify(kinds), new Date().toISOString()).run();
    return json({ added: r.meta.changes > 0 }, 201);
  }
  if (name && what === 'rows' && rawId && request.method === 'DELETE') {
    const r = await env.DB.prepare('DELETE FROM link_rows WHERE id = ? AND tester = ?').bind(Number(rawId), name).run();
    return json({ removed: r.meta.changes > 0 });
  }
  if (name && what === 'revoke' && request.method === 'POST') {
    // A stopped link's full link is no use to anyone, so it goes too.
    const r = await env.DB.prepare('UPDATE testers SET revoked_at = ?, full_link = NULL WHERE name = ? AND revoked_at IS NULL').bind(new Date().toISOString(), name).run();
    return json({ revoked: r.meta.changes > 0 });
  }
  if (name && what === 'log' && request.method === 'GET') {
    const limit = limitParam(url, 100);
    // CIV-5465: before=<id> pages back past the most one request returns (the weekly review reads every call in its
    // period); each row carries what the review reads: release, client, server, latency, cold start, colo and size.
    const before = Number(url.searchParams.get('before'));
    const older = Number.isInteger(before) && before > 0 ? ' AND id < ?' : '';
    const rows = await env.DB.prepare(`SELECT id, at, tool, args, question, question_id, ok, bad_input, result, ms, release_id, client_name, client_version, server_version, result_chars, cold, colo FROM calls WHERE tester = ? AND ${countedCall('')}${older} ORDER BY id DESC LIMIT ?`)
      .bind(...(older ? [name, before, limit] : [name, limit])).all();
    return json({ tester: name, calls: rows.results });
  }
  if (name && what === 'log' && request.method === 'DELETE') {
    const r = await env.DB.prepare('DELETE FROM calls WHERE tester = ?').bind(name).run();
    return json({ tester: name, deletedCalls: r.meta.changes });
  }
  if (name && !what && request.method === 'DELETE') {
    const [calls, tester] = await env.DB.batch([env.DB.prepare('DELETE FROM calls WHERE tester = ?').bind(name), env.DB.prepare('DELETE FROM testers WHERE name = ?').bind(name), env.DB.prepare('DELETE FROM link_rows WHERE tester = ?').bind(name)]);
    return json({ tester: name, deletedCalls: calls.meta.changes, deletedTester: tester.meta.changes > 0 });
  }
  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const run = callRunOf(request);
    const url = new URL(request.url);
    try {
      if (url.pathname === WORKER_HEALTH_PATH) {
        // CIV-3988: which releases this code reads, without loading one, so publish-data-release can hold a release the
        // live code would refuse (#2163). CIV-6370: `reads` lists what it follows (a manifest's reuse), checked by releaseMcpFiles.
        if (!url.searchParams.has('check')) return json({ ok: true, build: env.BUILD_SHA ?? null, code: env.CODE_HASH ?? null, version: stampedVersion(null, null, env.MCP_VERSION), accepts: ACCEPTED_RELEASE_VERSIONS, reads: MCP_READER_FEATURES });
        // CIV-3111: the deploy workflow's smoke check. The commit it deployed (BUILD_SHA, set with --var) and how many
        // agencies the current release serves, so CI can tell the new code is live and still answering.
        const release = await useCurrentRelease(env);
        return json({ ok: true, build: env.BUILD_SHA ?? null, code: env.CODE_HASH ?? null, version: stampedVersion(null, null, env.MCP_VERSION), release, agencies: (await data.availableAgencies()).length });
      }
      if (url.pathname.startsWith(`${MCP_ADMIN_PATH}/`)) return await handleAdmin(request, env, url);
      const more = MCP_MORE_PATH_PATTERN.exec(url.pathname);
      if (more) return await handleRequestMore(request, env, more[1]);
      const token = linkToken(request, url);
      if (token !== undefined) {
        // The link is looked up first, so a good link is always answered. Claude's and ChatGPT's servers call for many
        // people from shared addresses, so another person's failed attempts must never refuse it (addressLimit.ts).
        const tester = token ? await testerFor(token, env) : null;
        // CIV-5464: a refused link is logged with its reason and the app, never its token; an unknown link has no name.
        // Past its address's failed-attempt limit, a refusal writes and reads nothing more.
        const refused = async (name: string | null, reason: RefusalReason) => {
          const addr = await addressHashOf(request, env.ADMIN_TOKEN);
          const linkKey = addr ? `link:${addr}` : null;
          if (linkKey && addressBlocked(linkKey)) return;
          if (linkKey) await noteFailedAttempt(env, linkKey);
          const init = request.method === 'POST' ? initializeInfo(await readBody(request).catch(() => null)) : null;
          ctx.waitUntil(logRefused(env.DB, { tester: name, event: 'refused', reason, client: init?.client, protocolVersion: init?.protocolVersion ?? null, serverVersion: stampedVersion(env.BUILD_SHA, null, env.MCP_VERSION) }, addr));
        };
        if (!tester) { await refused(null, 'unknown link'); return json({ error: 'This link is not valid.' }, 401); }
        // CIV-4992: an expired link is refused, in plain words.
        if (mcpLinkExpired(tester.expiresAt, new Date())) { await refused(tester.name, 'expired link'); return json({ error: MCP_LINK_EXPIRED_MESSAGE }, 401); }
        run.check = isInternalCheckFor(request.headers, tester.kind) ? 1 : 0;
        return await handleMcp(request, env, ctx, tester, run);
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      // A tester's link holds their token (in the path or the query), so neither is logged.
      console.error(JSON.stringify({ error: e instanceof Error ? e.message : String(e), path: hideMcpTesterToken(url.pathname) }));
      return json({ error: 'Something went wrong on our side.' }, 500);
    }
  },
  // #1691: once a day, calls older than the retention period (12 months) are deleted; internal links' calls are kept (CIV-4222).
  async scheduled(controller, env, ctx): Promise<void> {
    if (controller.cron === BUSY_LINKS_CRON) {
      const alertKey = (env as TestEnv).LINEAR_API_KEY_MCP_REQUESTS;
      if (alertKey) ctx.waitUntil(reportBusyLinks(env.DB, new LinearClient(alertKey), new Date()).then(n => console.log(JSON.stringify({ busyLinksReported: n })), e => console.error(JSON.stringify({ error: `busy links not checked: ${e instanceof Error ? e.message : String(e)}` }))));
      else console.error(JSON.stringify({ error: 'LINEAR_API_KEY_MCP_REQUESTS is not set; busy links are not reported' }));
      return;
    }
    ctx.waitUntil(deleteOldCalls(env.DB, new Date()).then(n => console.log(JSON.stringify({ deletedOldCalls: n }))));
    // CIV-5453: the blocked-minute counts age out the same way.
    ctx.waitUntil(deleteOldBlocked(env.DB, new Date()).then(n => console.log(JSON.stringify({ deletedOldBlocked: n }))));
    // CIV-5464: and so do the connection rows.
    ctx.waitUntil(deleteOldConnections(env.DB, new Date()).then(n => console.log(JSON.stringify({ deletedOldConnections: n }))));
    // CIV-4354: the email on an answered request for more use is deleted (the form and the tool promise it).
    const key = (env as TestEnv).LINEAR_API_KEY_MCP_REQUESTS;
    if (key) ctx.waitUntil(deleteAnsweredEmails(new LinearClient(key)).then(n => console.log(JSON.stringify({ deletedRequestEmails: n })), e => console.error(JSON.stringify({ error: `request emails not deleted: ${e instanceof Error ? e.message : String(e)}` }))));
  },
} satisfies ExportedHandler<TestEnv>;
