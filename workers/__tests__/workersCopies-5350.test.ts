import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import archiver, { parseTripUpdates, parseVehiclePositions } from '../gtfs-rt-archiver/src/index';
import { packRun, snapshotFor, writeSnapshot } from '../gtfs-rt-archiver/src/v2';
import { fixturePositions, fixtureTrips, FIXTURE_NOW } from '../../shared/__tests__/fixtures/liveFeeds';
import { FEED_DECODE_OPTIONS } from '../../shared/rtFeed';
import { requestUrl } from '../../shared/request';
import { bucketBytes, bucketText } from '../bucketReaders';
import { clientInfoOfSession, sessionClientSuffix } from '../../shared/mcpCallLog';
import { liveRecorderFeed, type LiveRecorderFeed } from '../../shared/liveRecorderFeeds';
import { RECORDER_SLUGS } from '../../shared/liveArchiveFeeds';
import { livePackKey } from '../../shared/liveArchivePack';
import { hourTripsKey } from '../../shared/liveTripsToday';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../../shared/liveContract';
import { SITE_URL, MCP_ENDPOINT_PATH } from '../../shared/rules/paths';
import { MCP_AGENCY_CALLS_SHOWN, MCP_LINK_KIND_AGENCY, MCP_LINK_KIND_KEPT, MCP_CHECK_HEADER } from '../../shared/mcpLinks';
import { MCP_USAGE_LOG_LIMIT, mcpTesterLink } from '../../shared/mcpTesters';

// The hosted MCP and the Live reader are typed by their own tsconfigs (workers/*/tsconfig.json), which tsconfig.workers.json
// (this folder's) can't read, so they load at run time here instead of as imports.
const load = <T>(path: string): Promise<T> => import(/* @vite-ignore */ path);
const mcp = await load<{
  default: { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> };
  sessionIdFor(client: string, info?: { name: string | null; version: string | null }): string;
}>('../atlas-mcp/src/' + 'index');
const mcpWorker = mcp.default;
const { sessionIdFor } = mcp;
const { linkToken } = await load<{ linkToken(request: Request, url: URL): string | undefined }>('../atlas-mcp/src/' + 'linkToken');
const { linkTokenOf } = await load<{ linkTokenOf(link: string, origin: string): string | null }>('../atlas-mcp/src/' + 'linkRecords');
const { BLOCKED_MINUTE_SQL } = await load<{ BLOCKED_MINUTE_SQL: string }>('../atlas-mcp/src/' + 'blockedCalls');
const liveRead = (await load<{ default: { fetch(request: Request, env: unknown): Promise<Response> } }>('../atlas-live-read/src/' + 'index')).default;
const { LIVE_TOOLS, stampedVersion } = await load<{ LIVE_TOOLS: string[]; stampedVersion(sha?: string): string }>('../../mcp/' + 'tools');
const { SERVER_TOOLS } = await load<{ SERVER_TOOLS: { name: string }[] }>('../../mcp/' + 'serverTools');

// CIV-5350: the copies folded in workers/ and api/ behave as the copies did. Every literal below was read off the code
// as it was before the fold (requests, SQL text, stored bytes, answers), so a later change to any of them shows here.

const TOKEN = `${'A'.repeat(20)}-_`;
const HASH = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(TOKEN)))].map(b => b.toString(16).padStart(2, '0')).join('');
const copy = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

// ---------------------------------------------------------------------------------------------------------------------
// The recorder's requests: URL and headers of every feed it reads (v2.ts and the v1 archiver's headersFor).
// ---------------------------------------------------------------------------------------------------------------------
describe('the recorder reads each feed with the same request (feed key, decode options)', () => {
  const UA = `atlas-live-recorder/1.0 (${SITE_URL})`;
  const base: LiveRecorderFeed = { slug: 'hamilton', positionsUrl: 'https://x/vp', tripsUrl: 'https://x/tu', routeFilterSource: '.+', paceSec: 60 };
  const bucket = () => ({ put: async () => undefined }) as unknown as R2Bucket;

  function serve() {
    const seen: { url: string; headers: unknown }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown, init?: RequestInit) => {
      seen.push({ url: String(u), headers: init?.headers });
      return new Response(copy(fixturePositions()), { status: 200 });
    });
    return seen;
  }
  const requests = async (feed: LiveRecorderFeed, env: Record<string, unknown>) => {
    const seen = serve();
    await snapshotFor(feed, { BUCKET: bucket(), ...env }, FIXTURE_NOW);
    return seen.sort((a, b) => a.url.localeCompare(b.url));
  };

  it('decodes enums as names, longs as numbers and bytes as strings', async () => {
    expect(FEED_DECODE_OPTIONS).toEqual({ longs: Number, enums: String, bytes: String });
    expect(FEED_DECODE_OPTIONS.longs).toBe(Number);
    serve();
    const snap = await snapshotFor(base, { BUCKET: bucket() }, FIXTURE_NOW);
    expect(snap.sourceTimestamp).toBe(FIXTURE_NOW);
    expect(snap.records.map(r => r.id)).toEqual(['v1', 'v2', 'v3', 'v4']);
  });

  it('puts a header key in the apikey header and leaves the URL alone', async () => {
    expect(await requests({ ...base, apiKey: { env: 'K', header: true } }, { K: 'h 1' })).toEqual([
      { url: 'https://x/tu', headers: { 'User-Agent': UA, apikey: 'h 1' } },
      { url: 'https://x/vp', headers: { 'User-Agent': UA, apikey: 'h 1' } },
    ]);
  });

  it('puts a URL key after "?", or after "&" when the URL has a query, percent-encoded', async () => {
    expect(await requests({ ...base, apiKey: { env: 'K', param: 'key' } }, { K: 'k /&=1' })).toEqual([
      { url: 'https://x/tu?key=k%20%2F%26%3D1', headers: { 'User-Agent': UA } },
      { url: 'https://x/vp?key=k%20%2F%26%3D1', headers: { 'User-Agent': UA } },
    ]);
    expect(await requests({ ...base, positionsUrl: 'https://x/vp?a=1', tripsUrl: null, apiKey: { env: 'K', param: 'api_key' } }, { K: 'é+z' })).toEqual([
      { url: 'https://x/vp?a=1&api_key=%C3%A9%2Bz', headers: { 'User-Agent': UA } },
    ]);
  });

  it('a feed that names both takes the header and leaves the URL alone', async () => {
    expect(await requests({ ...base, tripsUrl: null, apiKey: { env: 'K', param: 'key', header: true } }, { K: 'both' })).toEqual([
      { url: 'https://x/vp', headers: { 'User-Agent': UA, apikey: 'both' } },
    ]);
  });

  it('refuses a feed whose key is not set, before any request', async () => {
    const seen = serve();
    for (const env of [{}, { K: '' }]) {
      await expect(snapshotFor({ ...base, apiKey: { env: 'K', param: 'key' } }, { BUCKET: bucket(), ...env }, FIXTURE_NOW)).rejects.toThrow('hamilton: K is not set');
    }
    expect(seen).toEqual([]);
  });

  it('each recorded feed gets its own URLs, with its key where its config puts it', async () => {
    const keyed: string[] = [];
    for (const slug of RECORDER_SLUGS) {
      const feed = liveRecorderFeed(slug)!;
      const urls = [feed.positionsUrl, ...(feed.tripsUrl ? [feed.tripsUrl] : []), ...(feed.extraFeeds ?? []).flatMap(p => [p.positionsUrl, ...(p.tripsUrl ? [p.tripsUrl] : [])])];
      if (feed.apiKey) {
        keyed.push(slug);
        continue;
      }
      expect((await requests(feed, {})).map(r => r.url), slug).toEqual([...urls].sort((a, b) => a.localeCompare(b)));
      for (const r of await requests(feed, {})) expect(r.headers, slug).toEqual({ 'User-Agent': UA });
    }
    // Only SF Muni's feed takes a key: in the URL as api_key, after the "?" its URL already has.
    expect(keyed).toEqual(['sfmta']);
    const sf = liveRecorderFeed('sfmta')!;
    expect(sf.apiKey).toEqual({ env: 'MUNI_511_API_KEY', param: 'api_key' });
    expect(await requests(sf, { MUNI_511_API_KEY: 'k 1&x' })).toEqual([
      { url: 'https://api.511.org/Transit/VehiclePositions?agency=SF&api_key=k%201%26x', headers: { 'User-Agent': UA } },
    ]);
  });

  it('the v1 archiver sends the STM key in the apikey header when the Worker has one, and no apikey otherwise', async () => {
    const UA1 = `atlas-gtfs-rt-archiver/1.0 (${SITE_URL})`;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = async (env: Record<string, unknown>) => {
      const seen = serve();
      await archiver.scheduled({ scheduledTime: Date.UTC(2026, 10, 18, 12, 0, 0) } as ScheduledEvent, { ARCHIVE_SHARD: 'stm', BUCKET: { put: async () => undefined }, ...env } as never);
      return seen.sort((a, b) => a.url.localeCompare(b.url));
    };
    expect(await run({ STM_API_KEY: 'k 1' })).toEqual([
      { url: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates', headers: { 'User-Agent': UA1, apikey: 'k 1' } },
      { url: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions', headers: { 'User-Agent': UA1, apikey: 'k 1' } },
    ]);
    for (const env of [{}, { STM_API_KEY: '' }]) {
      expect(await run(env)).toEqual([
        { url: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates', headers: { 'User-Agent': UA1 } },
        { url: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions', headers: { 'User-Agent': UA1 } },
      ]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The archiver's two parsers read a trip descriptor the same way.
// ---------------------------------------------------------------------------------------------------------------------
describe('the archiver parsers read a trip descriptor alike', () => {
  const varint = (n: number) => { const out: number[] = []; do { const b = n & 0x7f; n >>>= 7; out.push(n ? b | 0x80 : b); } while (n); return Uint8Array.from(out); };
  const cat = (...parts: Uint8Array[]) => { const r = new Uint8Array(parts.reduce((t, p) => t + p.length, 0)); let o = 0; for (const p of parts) { r.set(p, o); o += p.length; } return r; };
  const bytes = (n: number, v: Uint8Array) => cat(varint(n << 3 | 2), varint(v.length), v);
  const text = (n: number, s: string) => bytes(n, new TextEncoder().encode(s));
  const num = (n: number, v: number) => cat(varint(n << 3), varint(v));
  const f32 = (n: number, v: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return cat(varint(n << 3 | 5), b); };

  it('reads the recorded trip-update message', () => {
    expect(parseTripUpdates(copy(fixtureTrips()))).toEqual([
      { id: 't1', r: '5677', d: null, delay: 120 },
      { id: 't2', r: '5677', d: null, delay: -30 },
      { id: 't4', r: '5677', d: null, delay: null },
      { id: 't5', r: '5677', d: null, delay: null },
    ]);
  });

  it('reads the recorded vehicle-position message', () => {
    const none = { spd: null, stopId: null, stopSequence: null, currentStatus: null };
    expect(parseVehiclePositions(copy(fixturePositions()), /.+/)).toEqual([
      { id: 'v1', r: '5677', tripId: 't1', d: 0, lat: 43.25, lon: -79.87, brg: 90, ...none, t: FIXTURE_NOW - 20 },
      { id: 'v2', r: '5677', tripId: 'tX', d: 1, lat: 43.26, lon: -79.86, brg: null, ...none, t: FIXTURE_NOW - 5 },
      { id: 'v3', r: '99', tripId: 't9', d: null, lat: 43.2, lon: -79.8, brg: null, ...none, t: FIXTURE_NOW - 1 },
      { id: 'v4', r: '5677', tripId: 't4', d: 0, lat: 43.27, lon: -79.85, brg: null, spd: null, stopId: null, stopSequence: null, currentStatus: 1, t: FIXTURE_NOW - 3 },
    ]);
    expect(parseVehiclePositions(copy(fixturePositions()), /^5677$/).map(v => v.id)).toEqual(['v1', 'v2', 'v4']);
  });

  // Field order, a repeated field, a zero direction, an empty id and a bare route, in both parsers.
  const descriptors = {
    ordered: cat(text(1, 'a'), text(5, 'r1'), num(6, 1)),
    reversed: cat(num(6, 0), text(5, 'r2'), text(1, 'b')),
    repeated: cat(text(1, 'x'), text(1, 'y'), text(5, 'r3'), text(5, 'r4'), num(6, 2), num(6, 3)),
    emptyId: cat(text(1, ''), text(5, 'r5')),
    noRoute: cat(text(1, 'c')),
    unknown: cat(num(2, 9), text(1, 'd'), num(4, 1), text(5, 'r6'), f32(7, 1)),
  };
  it('reads each descriptor shape the same way in trip updates', () => {
    const entities = Object.values(descriptors).map(d => bytes(2, bytes(3, bytes(1, d))));
    expect(parseTripUpdates(copy(cat(...entities)))).toEqual([
      { id: 'a', r: 'r1', d: 1, delay: null },
      { id: 'b', r: 'r2', d: 0, delay: null },
      { id: 'y', r: 'r4', d: 3, delay: null },
      { id: 'c', r: '', d: null, delay: null },
      { id: 'd', r: 'r6', d: null, delay: null },
    ]);
  });
  it('reads each descriptor shape the same way in vehicle positions', () => {
    const position = cat(f32(1, 1), f32(2, 2));
    const entities = Object.values(descriptors).map(d => bytes(2, bytes(4, cat(bytes(1, d), bytes(2, position)))));
    const vehicle = (id: string, r: string, d: number | null) => ({ id: '', r, tripId: id, d, lat: 1, lon: 2, spd: null, brg: null, stopId: null, stopSequence: null, currentStatus: null, t: null });
    expect(parseVehiclePositions(copy(cat(...entities)), /.*/)).toEqual([
      vehicle('a', 'r1', 1),
      vehicle('b', 'r2', 0),
      vehicle('y', 'r4', 3),
      vehicle('', 'r5', null),
      vehicle('c', '', null),
      vehicle('d', 'r6', null),
    ]);
    expect(parseVehiclePositions(copy(cat(...entities)), /^r[24]$/).map(v => v.tripId)).toEqual(['b', 'y']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The hosted MCP's call log: its SQL, its question cleanup, its limits and its 24-hour cutoff.
// ---------------------------------------------------------------------------------------------------------------------
describe('the hosted MCP call log and admin reads', () => {
  const NOW = new Date('2026-11-18T12:00:00.000Z');
  const SINCE = '2026-11-17T12:00:00.000Z';
  // CIV-5878: with the link's own rows, whose Live kinds may open a Mac-only Live agency for that link alone.
  const TESTER_SQL = 'SELECT t.name, t.kind, t.daily_cap, t.expires_at, CASE WHEN (t.kind IS NOT \'internal\' OR t.daily_cap > 0) THEN (SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND c.at >= ? AND COALESCE(c.internal_check, 0) = 0) ELSE 0 END AS used, (SELECT json_group_array(json_object(\'city\', r.city, \'kinds\', r.kinds)) FROM link_rows r WHERE r.tester = t.name) AS link_rows FROM testers t WHERE t.token_hash = ? AND t.revoked_at IS NULL';
  const MORE_SQL = 'SELECT t.name, t.daily_cap, (SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND c.at >= ? AND COALESCE(c.internal_check, 0) = 0) AS used FROM testers t WHERE substr(t.token_hash, 1, ?) = ? AND t.revoked_at IS NULL';
  const FREEING_SQL = 'SELECT at FROM calls WHERE tester = ? AND at >= ? AND COALESCE(internal_check, 0) = 0 ORDER BY at LIMIT 1 OFFSET ?';
  const INSERT_TOOL = 'INSERT INTO calls (at, tester, tool, args, question, question_id, ok, bad_input, result, ms, release_id, client_name, client_version, server_version, result_chars, cold, colo, internal_check, token_via) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  const INSERT_REQUEST = 'INSERT INTO calls (at, tester, tool, args, question, question_id, ok, result, ms, release_id, client_name, client_version, server_version, result_chars, cold, colo, internal_check, token_via) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  const tool = SERVER_TOOLS.map(t => t.name).find(n => !LIVE_TOOLS.includes(n))!;

  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });

  function setup(rows: { tester?: unknown; more?: unknown } = {}, limiters: Record<string, unknown> = {}) {
    const calls: { sql: string; args: unknown[] }[] = [];
    const pending: Promise<unknown>[] = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => {
          calls.push({ sql, args });
          return {
            first: async () => (sql === TESTER_SQL ? rows.tester ?? null : sql === MORE_SQL ? rows.more ?? null : null),
            all: async () => ({ results: [] }),
            run: async () => ({ meta: { changes: 1 } }),
          };
        },
      }),
    };
    const env = { DB, ADMIN_TOKEN: 's3cret', DAILY_CALL_CAP: '300', BUILD_SHA: 'abc1234', MCP_DATA_BASE: 'https://data.test/base', TESTER_LIMIT: { limit: async () => ({ success: true }) }, ...limiters };
    const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
    const send = async (request: Request) => { const res = await mcpWorker.fetch(request, env, ctx); await Promise.all(pending); return res; };
    return { calls, send };
  }
  const admin = (path: string) => new Request(`https://mcp.test${path}`, { headers: { authorization: 'Bearer s3cret' } });
  const rpc = (name: string, args: Record<string, unknown>) => new Request(`https://mcp.test/t/${TOKEN}${MCP_ENDPOINT_PATH}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const row = { name: 'bob', kind: 'tester', daily_cap: null, expires_at: null, used: 3 };

  it('clamps the log and agency-call limits to 1 to MCP_USAGE_LOG_LIMIT, and reads a missing one as the default', async () => {
    expect(MCP_USAGE_LOG_LIMIT).toBe(500);
    const limits = async (path: string, params: (string | null)[]) => {
      const out: unknown[] = [];
      for (const p of params) {
        const { calls, send } = setup();
        await send(admin(`${path}${p === null ? '' : `?limit=${p}`}`));
        out.push(calls[0].args.at(-1));
        if (p === null) expect(calls[0].sql).toBe(path.includes('agency') ? 'SELECT c.id, c.at, c.tester, c.tool, c.question, c.ok, c.result FROM calls c JOIN testers t ON t.name = c.tester WHERE COALESCE(c.internal_check, 0) = 0 AND t.kind = ? ORDER BY c.id DESC LIMIT ?' : 'SELECT id, at, tool, args, question, question_id, ok, bad_input, result, ms, release_id, client_name, client_version, server_version, result_chars, cold, colo FROM calls WHERE tester = ? AND COALESCE(internal_check, 0) = 0 ORDER BY id DESC LIMIT ?');
      }
      return out;
    };
    const params = [null, '', '0', '-5', '1', '7.5', '250', '500', '501', '9999', 'abc'];
    expect(await limits('/admin/testers/bob/log', params)).toEqual([100, 100, 1, 1, 1, 7, 250, 500, 500, 500, 100]); // CIV-6673: empty or non-number reads the default, a fraction is floored
    expect(await limits('/admin/agency-calls', params)).toEqual([MCP_AGENCY_CALLS_SHOWN, MCP_AGENCY_CALLS_SHOWN, 1, 1, 1, 7, 250, 500, 500, 500, MCP_AGENCY_CALLS_SHOWN]);
    const { calls, send } = setup();
    await send(admin('/admin/agency-calls?limit=3'));
    expect(calls[0].args).toEqual([MCP_LINK_KIND_AGENCY, 3]);
    const log = setup();
    await log.send(admin('/admin/testers/bob/log?limit=3'));
    expect(log.calls[0].args).toEqual(['bob', 3]);
  });

  it('gives an Internal link 120 calls a minute and every other link 30, by kind and never by name (CIV-7286)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
    // The numbers are the deploy config's own, so this fails if either is changed there.
    const config = readFileSync(new URL('../atlas-mcp/wrangler.jsonc', import.meta.url), 'utf8');
    const limiter = (name: string) => {
      const max = Number(new RegExp(`"name": "${name}",[^\\n]*"limit": (\\d+), "period": 60 `).exec(config)![1]);
      const used = new Map<string, number>();
      return { limit: async ({ key }: { key: string }) => { used.set(key, (used.get(key) ?? 0) + 1); return { success: used.get(key)! <= max }; } };
    };
    const answered = async (kind: string | null) => {
      const { send } = setup({ tester: { ...row, kind } }, { TESTER_LIMIT: limiter('TESTER_LIMIT'), INTERNAL_LIMIT: limiter('INTERNAL_LIMIT') });
      let n = 0;
      for (let i = 0; i < 125; i++) if (!(await (await send(rpc(tool, { agency: 'x' }))).text()).includes('Too many requests')) n++;
      return n;
    };
    expect(await answered('internal')).toBe(120);
    for (const kind of ['tester', 'agency', null]) expect(await answered(kind)).toBe(30);
  });

  it('logs a tool call with the question cut to 2000 characters and the question ID trimmed and cut to 100', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
    const long = 'q'.repeat(2500);
    const cases: [unknown, unknown, string | null, string | null][] = [
      [long, `  ${'i'.repeat(150)}  `, 'q'.repeat(2000), 'i'.repeat(100)],
      [42, '   ', null, null],
      [undefined, 7, null, null],
      ['  keep  ', ' id ', '  keep  ', 'id'],
    ];
    for (const [question, questionId, wantQuestion, wantId] of cases) {
      const { calls, send } = setup({ tester: row });
      const res = await send(rpc(tool, { question, question_id: questionId, agency: 'x' }));
      expect(res.status).toBe(200);
      expect(calls[0]).toEqual({ sql: TESTER_SQL, args: [SINCE, HASH] });
      const insert = calls.find(c => c.sql === INSERT_TOOL)!;
      expect(insert.args).toHaveLength(19);
      // CIV-5856: the way the token arrived, never the token.
      expect(insert.args.at(-1)).toBe('path');
      const [at, tester, name, args, q, id, ok, badInput, result, ms, release, clientName, clientVersion, server] = insert.args;
      expect([at, tester, name, args, q, id, release, clientName, clientVersion, server]).toEqual([NOW.toISOString(), 'bob', tool, '{"agency":"x"}', wantQuestion, wantId, 'local', null, null, stampedVersion('abc1234')]);
      expect([typeof ok, typeof badInput, typeof result, ms]).toEqual(['number', 'number', 'string', 0]);
      // CIV-5465: the answer's size, a cold start flag, and the colo (none on a test request, which has no cf).
      const [resultChars, cold, colo, check] = insert.args.slice(14);
      expect([resultChars, [0, 1].includes(cold as number), colo]).toEqual([(result as string).length, true, null]);
      // CIV-5974: a call without the check header is a person's call (internal_check 0).
      expect(check).toBe(0);
    }
  });

  // CIV-5974, CIV-6083: our own check sends the header, and on an Internal link its call is logged as a check; on any
  // other link the same header is a normal call, so it counts like every other call on that link.
  it('logs a call that sends the check header as a check only on an Internal link', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
    const sendCheck = async (tester: unknown) => {
      const { calls, send } = setup({ tester });
      const req = rpc(tool, { question: 'q', question_id: 'i', agency: 'x' });
      const res = await send(new Request(req, { headers: { ...Object.fromEntries(req.headers), [MCP_CHECK_HEADER]: '1' } }));
      expect(res.status).toBe(200);
      return calls.find(c => c.sql === INSERT_TOOL)!.args.slice(-2);
    };
    expect(await sendCheck({ ...row, kind: MCP_LINK_KIND_KEPT })).toEqual([1, 'path']);
    expect(await sendCheck(row)).toEqual([0, 'path']);
  });

  it('logs a request for more use the same way, without bad_input', async () => {
    const { calls, send } = setup({ tester: row });
    const res = await send(rpc('request_more_use', { question: 'q'.repeat(2500), question_id: `  ${'i'.repeat(150)}  `, contact: 'a@b.test' }));
    expect(res.status).toBe(200);
    const insert = calls.find(c => c.sql === INSERT_REQUEST)!;
    expect(insert.args).toHaveLength(18);
    expect(insert.args.at(-1)).toBe('path');
    const [at, tester, name, args, q, id, ok, result, ms, release, clientName, clientVersion, server] = insert.args;
    expect([at, tester, name, args, q, id, ok, release, clientName, clientVersion, server]).toEqual([NOW.toISOString(), 'bob', 'request_more_use', '{"contact":"(given)"}', 'q'.repeat(2000), 'i'.repeat(100), 0, null, null, null, stampedVersion('abc1234')]);
    expect([typeof result, ms]).toEqual(['string', 0]);
    const blank = setup({ tester: row });
    await blank.send(rpc('request_more_use', { question_id: '   ' }));
    expect(blank.calls.find(c => c.sql === INSERT_REQUEST)!.args.slice(3, 6)).toEqual(['{}', null, null]);
  });

  it('counts a link\'s calls since 24 hours ago, in the token lookup, the request-more page and the freeing-call lookup', async () => {
    const REF = HASH.slice(0, 16);
    const more = setup({ more: { name: 'bob', daily_cap: null, used: 3 } });
    expect((await more.send(new Request(`https://mcp.test/more/${REF}`))).status).toBe(200);
    expect(more.calls).toEqual([{ sql: MORE_SQL, args: [SINCE, 16, REF] }]);
    const over = setup({ tester: { ...row, used: 305 } });
    const res = await over.send(rpc(tool, { question: 'q', question_id: 'i' }));
    expect((await res.json() as { result: { isError: boolean } }).result.isError).toBe(true);
    // CIV-5453: the turned-away call adds one to the link's blocked minute.
    expect(over.calls).toEqual([{ sql: TESTER_SQL, args: [SINCE, HASH] }, { sql: FREEING_SQL, args: ['bob', SINCE, 5] }, { sql: BLOCKED_MINUTE_SQL, args: ['bob', NOW.toISOString().slice(0, 16)] }]);
  });

  it('writes a session ID of base64url text, and reads the app back out of it', () => {
    const random = new Uint8Array([251, 255, 254, 250, 0, 1, 2, 3, 4, 5, 6, 7]);
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint8Array) => { a.set(random); return a; }) as never);
    expect(sessionIdFor('claude')).toBe('claude--__--gABAgMEBQYH');
    expect(sessionIdFor('claude', { name: 'Claude', version: '1.2' })).toBe('claude--__--gABAgMEBQYH.WyJDbGF1ZGUiLCIxLjIiXQ');
    expect(sessionClientSuffix({ name: 'Café ü ✓', version: 'v?>~' })).toBe('.WyJDYWbDqSDDvCDinJMiLCJ2Pz5-Il0');
    expect(sessionClientSuffix({ name: null, version: '9' })).toBe('.W251bGwsIjkiXQ');
    expect(sessionClientSuffix({ name: null, version: null })).toBe('');
    expect(clientInfoOfSession('claude-abc.WyJDYWbDqSDDvCDinJMiLCJ2Pz5-Il0')).toEqual({ name: 'Café ü ✓', version: 'v?>~' });
    expect(clientInfoOfSession('claude-abc.W251bGwsIjkiXQ')).toEqual({ name: null, version: '9' });
    expect(clientInfoOfSession('claude-abc')).toEqual({ name: null, version: null });
    expect(clientInfoOfSession('claude-abc.!!!')).toEqual({ name: null, version: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A link's token: one shape for the path, the headers and the stored full link.
// ---------------------------------------------------------------------------------------------------------------------
describe('a tester token has one shape (20 to 128 of A-Z a-z 0-9 _ -)', () => {
  const ORIGIN = 'https://mcp.test';
  const tokens = { short: 'a'.repeat(19), min: 'a'.repeat(20), mixed: `${'Az09_-'.repeat(3)}Az`, max: 'b'.repeat(128), long: 'b'.repeat(129), dot: `${'a'.repeat(20)}.`, space: `${'a'.repeat(20)} ` };
  const inPath = (token: string) => { const url = new URL(mcpTesterLink(token, ORIGIN)); return linkToken(new Request(url), url); };

  it('reads a token from the private path', () => {
    expect(Object.fromEntries(Object.entries(tokens).map(([k, t]) => [k, inPath(t)]))).toEqual({ short: '', min: tokens.min, mixed: tokens.mixed, max: tokens.max, long: '', dot: '', space: '' });
  });
  it('reads a token from the header on /mcp (never ?key=, CIV-5856), and nothing from another path', () => {
    const read = (init: RequestInit, search = '') => { const url = new URL(`${ORIGIN}${MCP_ENDPOINT_PATH}${search}`); return linkToken(new Request(url, init), url); };
    expect(read({ headers: { Authorization: `Bearer ${tokens.min}` } })).toBe(tokens.min);
    expect(read({ headers: { 'X-Api-Key': tokens.max } })).toBe(tokens.max);
    expect(read({ headers: { 'X-Api-Key': tokens.mixed } })).toBe(tokens.mixed);
    expect(read({}, `?key=${tokens.mixed}`)).toBe('');
    expect(read({ headers: { 'X-Api-Key': tokens.short } })).toBe('');
    expect(read({ headers: { 'X-Api-Key': tokens.long } })).toBe('');
    expect(read({})).toBe('');
    const other = new URL(`${ORIGIN}/other`);
    expect(linkToken(new Request(other), other)).toBeUndefined();
  });
  it('finds the token in a stored full link only when it is this server\'s and well-formed', () => {
    const link = (t: string) => mcpTesterLink(t, ORIGIN);
    expect(Object.fromEntries(Object.entries(tokens).map(([k, t]) => [k, linkTokenOf(link(t), ORIGIN)]))).toEqual({ short: null, min: tokens.min, mixed: tokens.mixed, max: tokens.max, long: null, dot: null, space: null });
    expect(linkTokenOf(`${link(tokens.min)}/`, ORIGIN)).toBe(tokens.min);
    expect(linkTokenOf(link(tokens.min), 'https://other.test')).toBeNull();
    expect(linkTokenOf(`${ORIGIN}/x/${tokens.min}/mcp`, ORIGIN)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// R2 readers: the recorder's pack reader and the Live reader's bucket reads.
// ---------------------------------------------------------------------------------------------------------------------
describe('R2 key readers read the same bytes and text, and null for a missing key', () => {
  it('the pack run reads each snapshot\'s bytes from the bucket and skips a missing key', async () => {
    const feed: LiveRecorderFeed = { slug: 'hamilton', positionsUrl: 'https://x/vp', tripsUrl: 'https://x/tu', routeFilterSource: '.+', paceSec: 60 };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) => new Response(copy(String(u).endsWith('/vp') ? fixturePositions() : fixtureTrips()), { status: 200 }));
    const store = new Map<string, ArrayBuffer>();
    const puts: { key: string; size: number; type: unknown }[] = [];
    const reads: string[] = [];
    const BUCKET = {
      put: async (key: string, body: ArrayBuffer, meta?: { httpMetadata?: { contentType?: string } }) => { store.set(key, body); puts.push({ key, size: body.byteLength, type: meta?.httpMetadata?.contentType }); },
      get: async (key: string) => { reads.push(key); const body = store.get(key); return body ? { arrayBuffer: async () => body } : null; },
    } as unknown as R2Bucket;
    const hour = 1_794_999_600;
    await writeSnapshot({ BUCKET }, await snapshotFor(feed, { BUCKET }, hour + 420));
    puts.length = 0;
    reads.length = 0;
    const results = await packRun([feed], { BUCKET }, (hour + 3600 + 180) * 1000);
    expect(results.map(r => r.status)).toEqual(['fulfilled']);
    const value = (results[0] as PromiseFulfilledResult<string>).value;
    expect(value.startsWith(`${livePackKey('hamilton', hour)}: 1 snapshots (`)).toBe(true);
    // CIV-5473: then the hour's trip count, from the same reads.
    expect(puts.map(p => [p.key, p.type])).toEqual([[livePackKey('hamilton', hour), 'application/octet-stream'], [hourTripsKey('hamilton', hour), 'application/json']]);
    expect(value).toBe(`${livePackKey('hamilton', hour)}: 1 snapshots (${puts[0].size} B), trips counted`);
    expect(reads).toHaveLength(60);
    // Nothing recorded that hour: no pack written.
    puts.length = 0;
    expect((await packRun([feed], { BUCKET }, (hour + 7200 + 180) * 1000) as PromiseFulfilledResult<string>[]).map(r => r.value)).toEqual([`hamilton pack ${hour + 3600}: no snapshots`]);
    expect(puts).toEqual([]);
  });

  it('the Live reader serves the newest snapshot the bucket holds, and 404s when it holds none', async () => {
    const snap = (key: string) => JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt: Number(key.split('/').at(-1)!.replace('.json', '')), sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, tripsOk: true, headways: {}, records: [], network: { onTrip: 7, noTrip: 2 } });
    const reads: string[] = [];
    const LIVE_ARCHIVE = { get: async (key: string) => { reads.push(key); return key.startsWith('live/ttc/') ? { arrayBuffer: async () => copy(new TextEncoder().encode(snap(key))) } : null; } };
    const res = await liveRead.fetch(new Request('https://x.test/live/network-count?agency=ttc'), { LIVE_ARCHIVE, MCP_LIVE: {} });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ agency: 'ttc', vehicles: 7, noTrip: 2 });
    expect(reads.every(k => k.startsWith('live/ttc/'))).toBe(true);
    const none = await liveRead.fetch(new Request('https://x.test/live/network-count?agency=ttc'), { LIVE_ARCHIVE: { get: async () => null }, MCP_LIVE: {} });
    expect([none.status, await none.json()]).toEqual([404, { error: 'The recorder has no recent count for this agency.' }]);
  });

  it('the Live reader\'s file sources read a key as text, or null when it is missing', async () => {
    // The agency file is read through the private bucket's pointer: studio-live/current.json, then the file it names.
    const asked: string[] = [];
    const MCP_LIVE = { get: async (key: string) => { asked.push(key); return null; } };
    const res = await liveRead.fetch(new Request('https://x.test/live/agency?agency=ttc'), { LIVE_ARCHIVE: {}, MCP_LIVE });
    expect(res.status).toBeGreaterThanOrEqual(200);
    expect(asked[0]).toBe('studio-live/current.json');
  });
});

describe('the bucket readers', () => {
  const object = { arrayBuffer: async () => copy(new Uint8Array([0, 1, 255])), text: async () => 'héllo' };
  const bucket = { get: async (key: string) => (key === 'here' ? object : null) };
  it('read a key as bytes or text, and a missing key as null', async () => {
    expect(await bucketBytes(bucket)('here')).toEqual(new Uint8Array([0, 1, 255]));
    expect(await bucketBytes(bucket)('gone')).toBeNull();
    expect(await bucketText(bucket)('here')).toBe('héllo');
    expect(await bucketText(bucket)('gone')).toBeNull();
  });
  it('look the bucket up when read, and let a failed read fail', async () => {
    const reads: string[] = [];
    const lazy = { get: async (key: string) => { reads.push(key); throw new Error('boom'); } };
    const read = bucketText(lazy);
    expect(reads).toEqual([]);
    await expect(read('k')).rejects.toThrow('boom');
    await expect(bucketBytes(lazy)('k')).rejects.toThrow('boom');
    expect(reads).toEqual(['k', 'k']);
  });
});

describe('the API handlers read the request URL alike', () => {
  it('gives the path and query on a placeholder host, "/" when there is no URL', () => {
    const href = (url?: string) => requestUrl({ url }).href;
    expect([href('/api/geo?mode=privacy-region'), href('/p?lat=1&area=x'), href(undefined), href(''), href('https://x.test/a?b=c')]).toEqual([
      'https://atlas.invalid/api/geo?mode=privacy-region',
      'https://atlas.invalid/p?lat=1&area=x',
      'https://atlas.invalid/',
      'https://atlas.invalid/',
      'https://x.test/a?b=c',
    ]);
  });
});
