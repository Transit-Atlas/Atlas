/**
 * `npm run audit-live-state` (CIV-1689): what the GTFS-RT archive is really doing on Cloudflare.
 *
 *   1. Each archiver Worker's live cron schedules next to the `[triggers]` in its
 *      workers/gtfs-rt-archiver/wrangler*.toml (matched by the toml's `name`), with mismatches flagged.
 *   2. For each live bucket (atlas-live only since CIV-1906), the newest object under every
 *      prefix (`positions/<slug>/` and `<slug>/`; the cloud recorder's `live/<slug>/` and `packs/<slug>/`, #2064) and its age. Date folders are read newest-first,
 *      so only the newest day is listed. Slugs the archive config expects but the bucket lacks show "none". A paused shard's
 *      v1 prefixes say so, with since when and why (CIV-4844): their age is not the recorder's.
 *   3. Each bucket's lifecycle rules.
 *
 * Read-only: GET requests only. Auth: CLOUDFLARE_API_TOKEN if set, otherwise wrangler's OAuth token
 * (`npx wrangler login`). Account (#2064): CLOUDFLARE_ACCOUNT_ID if set (as the daily deploy sets it), otherwise the
 * `account_id` the archiver's wrangler config names (wrangler.recorder.toml), otherwise the token's only account.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_ARCHIVE_BUCKET_BY_SLUG, LIVE_ARCHIVE_SHARDS } from '../../shared/liveArchiveFeeds.js';
import { DEFAULT_LIVE_ARCHIVE_BUCKET } from '../../shared/rules/live.js';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots.js';
import { inSlotFiles, SLOT_FILE_FOLDER } from '../../shared/liveSlotFiles.js';
import { LIVE_PACK_PREFIX } from '../../shared/liveArchivePack.js';

const API = 'https://api.cloudflare.com/client/v4';
const WORKER_PREFIX = 'atlas-gtfs-rt-archiver-';
const DEFAULT_BUCKET = DEFAULT_LIVE_ARCHIVE_BUCKET;

// ---------- pure parts (unit-tested) ----------

export interface WranglerConfig { file: string; name: string | null; bucket: string | null; crons: string[]; accountId: string | null }

/** Reads the fields this audit needs from a wrangler.toml: top-level `name` and `account_id`, the R2 bucket, and `[triggers] crons`. */
export function parseWranglerToml(text: string, file = ''): WranglerConfig {
  let section = '';
  let name: string | null = null;
  let bucket: string | null = null;
  let accountId: string | null = null;
  const crons: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/#.*$/, '').trim();
    if (!line) continue;
    const header = line.match(/^\[\[?\s*([^\]]+?)\s*\]\]?$/);
    if (header) { section = header[1]; continue; }
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*=\s*(.*)$/);
    if (!kv) continue;
    const [, key, raw] = kv;
    if (section === '' && key === 'name') name = unquote(raw);
    else if (section === '' && key === 'account_id') accountId = unquote(raw);
    else if (section === 'r2_buckets' && key === 'bucket_name' && bucket === null) bucket = unquote(raw);
    else if (section === 'triggers' && key === 'crons') {
      let value = raw;
      // Multi-line arrays: keep reading until the closing bracket.
      while (!value.includes(']') && i + 1 < lines.length) value += ' ' + lines[++i].replace(/#.*$/, '').trim();
      for (const m of value.matchAll(/"([^"]*)"|'([^']*)'/g)) crons.push(m[1] ?? m[2]);
    }
  }
  return { file, name, bucket, crons, accountId };
}

function unquote(raw: string): string {
  const m = raw.trim().match(/^"([^"]*)"$|^'([^']*)'$/);
  return m ? (m[1] ?? m[2]) : raw.trim();
}

export type CronStatus = 'ok' | 'mismatch' | 'no toml' | 'not deployed';
export interface CronRow { worker: string; file: string | null; live: string[] | null; toml: string[] | null; status: CronStatus }

/** Pairs live Workers with their toml (by `name`) and flags any difference in cron schedules. */
export function compareCrons(live: Record<string, string[]>, configs: WranglerConfig[]): CronRow[] {
  const byName = new Map(configs.filter(c => c.name).map(c => [c.name as string, c]));
  const names = [...new Set([...Object.keys(live), ...byName.keys()])].sort();
  return names.map(worker => {
    const cfg = byName.get(worker);
    const liveCrons = live[worker];
    if (!cfg) return { worker, file: null, live: liveCrons, toml: null, status: 'no toml' as const };
    if (!liveCrons) return { worker, file: cfg.file, live: null, toml: cfg.crons, status: 'not deployed' as const };
    const same = sameSet(liveCrons, cfg.crons);
    return { worker, file: cfg.file, live: liveCrons, toml: cfg.crons, status: same ? 'ok' as const : 'mismatch' as const };
  });
}

function sameSet(a: string[], b: string[]): boolean {
  const norm = (xs: string[]) => [...new Set(xs.map(x => x.trim().replace(/\s+/g, ' ')))].sort().join('|');
  return norm(a) === norm(b);
}

/**
 * #2064: the Workers whose crons this audit reads: every v1 archiver (by its name prefix) and every Worker a config here
 * names, so the cloud recorder (atlas-live-recorder) is read too instead of showing as not deployed.
 */
export function workersToCheck(scriptIds: readonly string[], configs: readonly WranglerConfig[]): string[] {
  const named = new Set(configs.map(c => c.name).filter((n): n is string => !!n));
  return scriptIds.filter(id => id.startsWith(WORKER_PREFIX) || named.has(id));
}

/** #2064: the account to read: CLOUDFLARE_ACCOUNT_ID, else the one `account_id` the archiver configs name, else null (ask the token). */
export function accountFrom(envAccount: string | undefined, configs: readonly WranglerConfig[]): string | null {
  if (envAccount?.trim()) return envAccount.trim();
  const ids = [...new Set(configs.map(c => c.accountId).filter((a): a is string => !!a))];
  return ids.length === 1 ? ids[0] : null;
}

/** The top-level prefixes that hold one folder per agency (expanded one level when listing). */
export const PER_AGENCY_PREFIXES = ['positions/', `${LIVE_V2_PREFIX}/`, `${LIVE_PACK_PREFIX}/`];

/** Prefixes each bucket should have, from the archive shard list: the v1 archive's and the cloud recorder's (#2064). */
export function expectedPrefixes(): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const shard of LIVE_ARCHIVE_SHARDS) {
    for (const slug of shard.positionSlugs) (out[LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_BUCKET] ??= new Set()).add(`positions/${slug}/`);
    for (const slug of shard.tripSlugs) (out[LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_BUCKET] ??= new Set()).add(`${slug}/`);
    if ('v2Slugs' in shard && 'recording' in shard && shard.recording) {
      for (const slug of shard.v2Slugs) {
        const set = (out[LIVE_ARCHIVE_BUCKET_BY_SLUG[slug] ?? DEFAULT_BUCKET] ??= new Set());
        set.add(`${LIVE_V2_PREFIX}/${slug}/`);
        set.add(`${LIVE_PACK_PREFIX}/${slug}/`);
      }
    }
  }
  return Object.fromEntries(Object.entries(out).map(([b, s]) => [b, [...s].sort()]));
}

/** CIV-7607: while recordings are in slot files, what the recorder's live/ folders hold, so an agency's own old folder doesn't read as a stopped feed. */
export function slotFileNote(prefix: string, nowSec: number): string | null {
  if (!inSlotFiles(nowSec) || !prefix.startsWith(`${LIVE_V2_PREFIX}/`)) return null;
  if (prefix === `${LIVE_V2_PREFIX}/${SLOT_FILE_FOLDER}/`) return 'every agency\'s recordings';
  return prefix === `${LIVE_V2_PREFIX}/days/` ? 'each day\'s list' : `late files only; recordings are in ${LIVE_V2_PREFIX}/${SLOT_FILE_FOLDER}/`;
}

/**
 * CIV-4844: the v1 prefixes of paused shards (shared/liveArchiveFeeds.ts `paused`), with why and since when, so an old
 * newest object there reads as paused, not as stale Live data (ttc, hamilton, kingston and mbta stopped on 2026-11-26 when
 * the cloud recorder took over, CIV-2217). A prefix an active shard also writes is not listed.
 */
export function pausedPrefixes(): Record<string, string> {
  const paused = new Map<string, string>();
  const active = new Set<string>();
  for (const shard of LIVE_ARCHIVE_SHARDS) {
    const prefixes = [...shard.positionSlugs.map(slug => `positions/${slug}/`), ...shard.tripSlugs.map(slug => `${slug}/`)];
    const p = 'paused' in shard ? shard.paused : undefined;
    for (const prefix of prefixes) {
      if (p) paused.set(prefix, `paused since ${p.since}: ${p.reason}`);
      else active.add(prefix);
    }
  }
  return Object.fromEntries([...paused].filter(([prefix]) => !active.has(prefix)));
}

export function formatAge(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 120) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 72 ? `${h} h` : `${Math.round(h / 24)} days`;
}

// ---------- Cloudflare API (read-only) ----------

const WRANGLER_CONFIG_PATHS = [
  join(homedir(), 'Library/Preferences/.wrangler/config/default.toml'),
  join(homedir(), '.config/.wrangler/config/default.toml'),
  join(homedir(), '.wrangler/config/default.toml'),
];

function resolveToken(): string {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN;
  const file = WRANGLER_CONFIG_PATHS.find(p => existsSync(p));
  if (!file) throw new Error('No Cloudflare credentials: set CLOUDFLARE_API_TOKEN, or run `npx wrangler login`.');
  const text = readFileSync(file, 'utf8');
  const token = text.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
  if (!token) throw new Error(`No oauth_token in ${file}: set CLOUDFLARE_API_TOKEN, or run \`npx wrangler login\`.`);
  const expires = text.match(/^expiration_time\s*=\s*"([^"]+)"/m)?.[1];
  if (expires && Date.parse(expires) < Date.now()) {
    throw new Error(`The wrangler OAuth token expired at ${expires}. Run \`npx wrangler whoami\` (refreshes it) or \`npx wrangler login\`.`);
  }
  return token;
}

interface CfEnvelope<T> { success: boolean; errors: { message: string }[]; result: T; result_info?: { cursor?: string; is_truncated?: boolean; delimited?: string[] } }

function makeClient(token: string) {
  return async function get<T>(path: string): Promise<CfEnvelope<T>> {
    const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    const body = await res.json() as CfEnvelope<T>;
    if (!res.ok || !body.success) throw new Error(`GET ${path.replace(/\?.*/, '')}: HTTP ${res.status} ${body.errors?.map(e => e.message).join('; ') ?? ''}`);
    return body;
  };
}
export type Get = ReturnType<typeof makeClient>;

const WORKER_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../workers/gtfs-rt-archiver');

/** The archiver Worker configs in the repo. */
export function archiverConfigs(): WranglerConfig[] {
  return readdirSync(WORKER_DIR).filter(f => /^wrangler.*\.toml$/.test(f)).sort()
    .map(f => parseWranglerToml(readFileSync(join(WORKER_DIR, f), 'utf8'), f));
}

async function resolveAccount(get: Get): Promise<string> {
  const named = accountFrom(process.env.CLOUDFLARE_ACCOUNT_ID, archiverConfigs());
  if (named) return named;
  const { result } = await get<{ id: string; name: string }[]>('/accounts');
  if (result.length !== 1) throw new Error(`Token sees ${result.length} accounts: set CLOUDFLARE_ACCOUNT_ID.`);
  return result[0].id;
}

/** A read-only Cloudflare API client and the account it reads (CIV-3671: the recorder's daily deploy reads snapshots with it too). */
export async function cloudflareClient(): Promise<{ get: Get; account: string }> {
  const get = makeClient(resolveToken());
  return { get, account: await resolveAccount(get) };
}

interface R2Object { key: string; last_modified: string }

async function listDelimited(get: Get, acct: string, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const q = new URLSearchParams({ prefix, delimiter: '/', per_page: '1000', ...(cursor ? { cursor } : {}) });
    const r = await get<R2Object[]>(`/accounts/${acct}/r2/buckets/${bucket}/objects?${q}`);
    out.push(...(r.result_info?.delimited ?? []));
    cursor = r.result_info?.is_truncated ? r.result_info.cursor : undefined;
  } while (cursor);
  return out.sort();
}

/** Newest object under `prefix`, reading `<prefix><date>/` folders newest-first. Keys within a day are unix seconds, so the last key is the newest. */
export async function newestObject(get: Get, acct: string, bucket: string, prefix: string): Promise<R2Object | null> {
  const days = (await listDelimited(get, acct, bucket, prefix)).reverse();
  for (const day of days) {
    let last: R2Object | null = null;
    let cursor: string | undefined;
    do {
      const q = new URLSearchParams({ prefix: day, per_page: '1000', ...(cursor ? { cursor } : {}) });
      const r = await get<R2Object[]>(`/accounts/${acct}/r2/buckets/${bucket}/objects?${q}`);
      if (r.result.length) last = r.result[r.result.length - 1];
      cursor = r.result_info?.is_truncated ? r.result_info.cursor : undefined;
    } while (cursor);
    if (last) return last;
  }
  return null;
}

interface LifecycleRule {
  id: string; enabled: boolean; conditions?: { prefix?: string };
  deleteObjectsTransition?: { condition: { type: string; maxAge?: number; date?: string } };
  abortMultipartUploadsTransition?: { condition: { maxAge?: number } };
}

function describeRule(rule: LifecycleRule): string {
  const scope = rule.conditions?.prefix ? `prefix "${rule.conditions.prefix}"` : 'all prefixes';
  const days = (s?: number) => (s === undefined ? '?' : `${Math.round(s / 86400)} days`);
  const action = rule.deleteObjectsTransition
    ? `delete after ${rule.deleteObjectsTransition.condition.maxAge !== undefined ? days(rule.deleteObjectsTransition.condition.maxAge) : rule.deleteObjectsTransition.condition.date}`
    : rule.abortMultipartUploadsTransition ? `abort multipart uploads after ${days(rule.abortMultipartUploadsTransition.condition.maxAge)}` : 'other action';
  return `${rule.enabled ? '' : '(disabled) '}${rule.id}: ${action}, ${scope}`;
}

// ---------- main ----------

async function main() {
  const { get, account: acct } = await cloudflareClient();
  const configs = archiverConfigs();

  const scripts = workersToCheck((await get<{ id: string }[]>(`/accounts/${acct}/workers/scripts`)).result.map(s => s.id), configs);
  const live: Record<string, string[]> = {};
  for (const id of scripts) {
    live[id] = (await get<{ schedules: { cron: string }[] }>(`/accounts/${acct}/workers/scripts/${id}/schedules`)).result.schedules.map(s => s.cron);
  }
  const show = (xs: string[] | null) => (xs === null ? '-' : xs.length ? xs.join(', ') : 'none');
  console.log(`Archiver Workers: live cron vs toml (account ${acct})`);
  for (const row of compareCrons(live, configs)) {
    const flag = row.status === 'ok' ? '' : `   <-- ${row.status.toUpperCase()}`;
    console.log(`  ${row.worker.padEnd(44)} live: ${show(row.live).padEnd(12)} toml (${row.file ?? '-'}): ${show(row.toml)}${flag}`);
  }

  const expected = expectedPrefixes();
  const paused = pausedPrefixes();
  const now = Date.now();
  for (const bucket of Object.keys(expected).sort()) {
    console.log(`\nBucket ${bucket}: newest object per prefix`);
    const top = await listDelimited(get, acct, bucket, '');
    const found = [
      ...top.filter(p => !PER_AGENCY_PREFIXES.includes(p)),
      ...(await Promise.all(PER_AGENCY_PREFIXES.filter(p => top.includes(p)).map(p => listDelimited(get, acct, bucket, p)))).flat(),
    ];
    for (const prefix of [...new Set([...found, ...expected[bucket]])].sort()) {
      const obj = found.includes(prefix) ? await newestObject(get, acct, bucket, prefix) : null;
      const slotNote = slotFileNote(prefix, now / 1000);
      const note = slotNote ? `  (${slotNote})` : paused[prefix] ? `  (${paused[prefix]})` : expected[bucket].includes(prefix) ? '' : '  (not in the archive config)';
      console.log(obj
        ? `  ${prefix.padEnd(24)} ${obj.key.slice(prefix.length).padEnd(28)} ${formatAge(now - Date.parse(obj.last_modified))} old${note}`
        : `  ${prefix.padEnd(24)} none${note}`);
    }
    console.log(`Bucket ${bucket}: lifecycle rules`);
    const rules = (await get<{ rules: LifecycleRule[] }>(`/accounts/${acct}/r2/buckets/${bucket}/lifecycle`)).result.rules;
    for (const rule of rules) console.log(`  ${describeRule(rule)}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
