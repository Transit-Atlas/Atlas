#!/usr/bin/env npx tsx
/**
 * Upload one agency's locally built History v2 files to the PRIVATE archive bucket
 * (docs/data/DATA_HISTORY.md "Publishing History v2 (runbook)").
 *
 *   npm run history:upload -- --slug marta --dir tmp/history-v2                  dry run (default)
 *   ATLAS_HISTORY_V2=1 npm run history:upload -- --slug marta --dir tmp/history-v2 --write
 *   --period <periodKey>   only that period (optional)
 *   --zip-dir <dir>        CIV-5048: the zips the rebuild read; when it holds none and the rebuild wrote nothing, the agency
 *                          has nothing to rebuild: it prints NOTHING TO REBUILD and exits 0 instead of refusing
 *
 * Reads what `backfill-history-v2.ts --out-dir <dir> --shapes` wrote:
 *   <dir>/history-v2/{slug}/{periodKey}.json          sidecars
 *   <dir>/history-v2-shapes/{slug}/{periodKey}.json   per-period shapes
 * and puts each at the same key through r2ArchiveSink. Keys are immutable: new -> put, identical
 * existing -> no-op, different existing -> CONFLICT (run stops, exit 1, nothing is overwritten).
 * All conflicts are checked before the first write, and a conflict that appears mid-run (a race)
 * stops the run at once. Exactly one agency per run. Every file is validated first (sidecars with
 * parseHistoryV2Sidecar; slug and periodKey must match the path); one bad file refuses the whole run.
 * A period whose sidecar has refDateQuality.holiday and no repick is skipped with a warning
 * (the build would drop it anyway), together with its shapes file.
 * The dry run reads the archive bucket only when credentials are configured
 * (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ARCHIVE_BUCKET_NAME).
 *
 *   --replace-approved <ticket>   CIV-1430, the one exception to "never overwritten": the ticket must approve
 *                                 exactly this slug (historyV2Replace.ts APPROVED_REPLACEMENTS). A differing
 *                                 sidecar is then replaced only when the approval's check passes: mode
 *                                 'weekend' allows only added weekend p / t / tp (checkWeekendOnlyAddition),
 *                                 mode 'full' any route change with every top-level field unchanged
 *                                 (checkFullReplacement); CIV-4374 covers every slug (APPROVED_REREADS), mode 'reread' (checkRereadReplacement);
 *                                 under 'reread', a sidecar already re-read whose values equal the rebuild's
 *                                 (sameSidecar) is a SKIP, not a conflict (CIV-4374, write run 49195334925), and
 *                                 one whose rebuild only adds noTripPeriods (addsNoTripPeriodsOnly) a REPLACE,
 *                                 one whose rebuild read the feed it was built from (<dir>/history-v2-read/, matched
 *                                 by sameFeedAsRead) a REPLACE "same feed, later rules" (Ryan's pick 1, "one rule
 *                                 across History"), and one that differs otherwise keeps its published file (KEPT
 *                                 PUBLISHED, listed with its differences; run 49240798898); any other refusal stays a CONFLICT,
 *                                 is reported field by field, and stops the run with nothing written. Shapes
 *                                 files are never replaced. Before each replacement the old body is copied to
 *                                 an immutable backup key (history-v2-replaced/<ticket>/...), read back and
 *                                 compared; the key is re-read just before the write (it must still hold the old
 *                                 body) and the new body is read back after it.
 *
 *   --approve-vote-reread         CIV-4374 (History B), off by default: a sidecar already re-read whose zip the fetch
 *                                 picked by vote (sources.json beside --zip-dir, pickedBy 'vote') is replaced only
 *                                 with this flag, and then only when routes alone differ; without it the period is
 *                                 KEPT PUBLISHED ("vote pick needs approval"). Periods never re-read are unaffected.
 *
 *   --rail-only <ticket>          CIV-437: upload rail-only sidecars and shapes (backfill-history-v2.ts --rail-only)
 *                                 beside an agency's published bus History. The ticket must approve exactly this slug
 *                                 (historyV2RailOnly.ts APPROVED_RAIL_ONLY). Every sidecar must hold only routes its
 *                                 supplementalRoutes attributes to one of the agency's supplemental feeds, keyed by the
 *                                 rail refDate; every shapes file only routes of its period's sidecar. Nothing is ever
 *                                 replaced, and a period key that any other archive file of the agency uses (bus change
 *                                 files, trip-time files, sidecars, shapes) refuses the whole run, so bus values cannot
 *                                 move. That check lists the archive, so it runs on --write and on a credentialed dry
 *                                 run; an uncredentialed dry run says it was skipped. Not combinable with --replace-approved.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHistoryV2Sidecar } from '../shared/historyV2Reader.js';
import type { HistoryV2Sink } from './historyV2.js';
import { assertWriteGate, byteLength, hasR2Credentials, isEntryPoint, parseFlags, type Env } from './historyPublishLib.js';
import { assertRailOnlyApproved, checkRailOnlySidecar, periodKeyPrefixes, periodKeysInUse } from './historyV2RailOnly.js';
import { ALREADY_READ_NOTRIP_REASON, assertReplacementApproved, checkReplacement, countAdded, parseReadFeed, readFeedPath, replacementBackupKey, sameFeedReason, sameSidecar, sha256Hex, VOTE_PICK_NEEDS_APPROVAL, voteRereadReason, type ReadFeed, type ReplacementCheck, type ReplacementMode, type VoteReread } from './historyV2Replace.js';

/**
 * 'already-read' (CIV-4374): under the main-stretch re-read, a sidecar an earlier run already re-read whose published
 * values equal the rebuild's (sameSidecar). Printed as SKIP, never written, not a conflict; the run goes on.
 * 'kept-published' (CIV-4374, History A 49240798898 stopped on nyct-bus-brooklyn 20270102): an already re-read sidecar
 * whose published values differ from the rebuild. That one period keeps its published file, is listed with its
 * differences (KEPT PUBLISHED), and the run goes on; never written.
 */
export type UploadState = 'new' | 'identical' | 'conflict' | 'replace' | 'already-read' | 'kept-published' | 'unknown';

/** CIV-4374: the line each kept period prints, which the history-rebuild workflow lists at the end. */
export const KEPT_PUBLISHED = 'KEPT PUBLISHED';

export interface UploadItem {
  key: string;
  kind: 'sidecar' | 'shapes';
  periodKey: string;
  body: string;
  bytes: number;
  state: UploadState;
  /** CIV-1430: the published body and the check, for a differing sidecar under --replace-approved. */
  existing?: string;
  check?: ReplacementCheck;
  /** CIV-4374: the feed the rebuild read for this period (<dir>/history-v2-read/), when the rebuild recorded it. */
  readFeed?: ReadFeed;
  /** CIV-4374 (History B): set when the fetch picked this period's zip by vote (sources.json pickedBy 'vote'). */
  vote?: VoteReread;
}

/**
 * CIV-4374 (History B): what the fetch (history-v2-fetch-pinned.ts) wrote to sources.json beside the zip folder: the
 * periods whose zip it picked by vote, and the periods it kept as published because the vote tied with no upload order or no zip covered
 * the anchor week. Empty when the file is missing or unreadable.
 */
export function readFetchVotes(zipDir: string): { picked: Set<string>; kept: Array<{ periodKey: string; reason: string }> } {
  const out = { picked: new Set<string>(), kept: [] as Array<{ periodKey: string; reason: string }> };
  const path = resolve(zipDir, '..', 'sources.json');
  if (!existsSync(path)) return out;
  try {
    const periods = (JSON.parse(readFileSync(path, 'utf8')) as { periods?: Array<{ periodKey?: unknown; pickedBy?: unknown; kept?: unknown }> }).periods ?? [];
    for (const p of periods) {
      if (typeof p.periodKey !== 'string') continue;
      if (p.pickedBy === 'vote') out.picked.add(p.periodKey);
      if (typeof p.kept === 'string') out.kept.push({ periodKey: p.periodKey, reason: p.kept });
    }
  } catch { /* not the fetch's sources.json: no vote picks known */ }
  return out;
}

export interface Remote {
  /** Read an archive object (null = missing). Used for dry-run and the pre-write conflict check. */
  peek(key: string): Promise<string | null>;
  /** r2ArchiveSink semantics: written | unchanged | conflict. */
  sink: HistoryV2Sink;
  /** CIV-1430 only: an unconditional put, used for an approved replacement after its checks. */
  overwrite?(key: string, body: string): Promise<void>;
  /** CIV-437 only: archive keys under a prefix, for the rail-only period-key check. */
  list?(prefix: string): Promise<string[]>;
}

export interface UploadRunOptions {
  argv: string[];
  env: Env;
  log?: (line: string) => void;
  /** Injected in tests; the real factory only runs on --write or a credentialed dry run. */
  makeRemote?: () => Promise<Remote>;
  /** CIV-437, injected in tests: the agency's supplemental feed URLs (default: config/agencies/{slug}.json). */
  railUrls?: readonly string[];
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const PERIOD_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export async function realRemote(): Promise<Remote> {
  const [{ r2ArchiveSink }, r2] = await Promise.all([import('./historyV2.js'), import('./r2.js')]);
  return { peek: key => r2.r2GetArchive(key), sink: await r2ArchiveSink(), overwrite: (key, body) => r2.r2PutArchiveJson(key, body), list: prefix => r2.r2ListArchive(prefix) };
}

function isCoord(c: unknown): boolean {
  return Array.isArray(c) && c.length === 2 && c.every(n => typeof n === 'number' && Number.isFinite(n));
}

/** Check a per-period shapes archive file (the shape buildPeriodShapes writes). Returns an error message or null. */
export function checkPeriodShapes(input: unknown, slug: string, periodKey: string): string | null {
  const o = input as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'not a JSON object';
  if (o.version !== 1) return `unsupported shapes version ${String(o.version)}`;
  if (o.slug !== slug) return `slug in file is ${String(o.slug)}, expected ${slug}`;
  if (o.periodKey !== periodKey) return `periodKey in file is ${String(o.periodKey)}, expected ${periodKey}`;
  if (typeof o.refDate !== 'string') return 'refDate missing';
  if (typeof o.decimals !== 'number' || typeof o.toleranceM !== 'number') return 'decimals/toleranceM missing';
  const routes = o.routes as Record<string, { c?: unknown }> | null;
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) return 'routes must be an object';
  for (const [k, r] of Object.entries(routes)) {
    if (!r || !Array.isArray(r.c) || r.c.length < 2 || !r.c.every(isCoord)) return `route ${k}: c must be at least 2 [lon, lat] pairs`;
  }
  return null;
}

interface Scan { items: UploadItem[]; skipped: Array<{ periodKey: string; reason: string }>; errors: string[]; warnings: string[] }

function listJson(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).sort() : [];
}

/** Read and validate local files. Pure of R2. */
export function scanLocal(dir: string, slug: string, period?: string): Scan {
  const out: Scan = { items: [], skipped: [], errors: [], warnings: [] };
  const sidecarDir = resolve(dir, 'history-v2', slug);
  const shapesDir = resolve(dir, 'history-v2-shapes', slug);
  const skippedPeriods = new Set<string>();
  const sidecarPeriods = new Set<string>();

  for (const f of listJson(sidecarDir)) {
    const periodKey = f.slice(0, -'.json'.length);
    if (period && periodKey !== period) continue;
    const key = `history-v2/${slug}/${f}`;
    const body = readFileSync(resolve(sidecarDir, f), 'utf8');
    let json: unknown;
    try { json = JSON.parse(body); } catch { out.errors.push(`${key}: not valid JSON`); continue; }
    const parsed = parseHistoryV2Sidecar(json);
    if (!parsed.ok) { out.errors.push(`${key}: ${parsed.error.code} at ${parsed.error.path || '(root)'}: ${parsed.error.message}`); continue; }
    const sc = parsed.value;
    if (sc.slug !== slug) { out.errors.push(`${key}: slug in file is ${sc.slug}, path says ${slug}`); continue; }
    if (sc.periodKey !== periodKey) { out.errors.push(`${key}: periodKey in file is ${sc.periodKey}, path says ${periodKey}`); continue; }
    const q = sc.refDateQuality;
    if (q?.holiday && !q.repicked) {
      out.skipped.push({ periodKey, reason: `holiday reference date, no repick (${q.reason}); the build would drop it` });
      skippedPeriods.add(periodKey);
      continue;
    }
    sidecarPeriods.add(periodKey);
    // CIV-4374: what the rebuild read for this period; a missing or unreadable record proves nothing (kept as published).
    const readPath = resolve(dir, readFeedPath(slug, periodKey));
    const readFeed = existsSync(readPath) ? parseReadFeed(readFileSync(readPath, 'utf8')) : null;
    if (existsSync(readPath) && !readFeed) out.warnings.push(`${readFeedPath(slug, periodKey)}: not a read-feed record, ignored`);
    out.items.push({ key, kind: 'sidecar', periodKey, body, bytes: byteLength(body), state: 'unknown', ...(readFeed ? { readFeed } : {}) });
  }

  for (const f of listJson(shapesDir)) {
    const periodKey = f.slice(0, -'.json'.length);
    if (period && periodKey !== period) continue;
    const key = `history-v2-shapes/${slug}/${f}`;
    if (skippedPeriods.has(periodKey)) { out.warnings.push(`${key}: skipped with its holiday-period sidecar`); continue; }
    const body = readFileSync(resolve(shapesDir, f), 'utf8');
    let json: unknown;
    try { json = JSON.parse(body); } catch { out.errors.push(`${key}: not valid JSON`); continue; }
    const err = checkPeriodShapes(json, slug, periodKey);
    if (err) { out.errors.push(`${key}: ${err}`); continue; }
    if (!sidecarPeriods.has(periodKey)) out.warnings.push(`${key}: no sidecar for this period in the run (shapes upload anyway; the build joins by sidecar period)`);
    out.items.push({ key, kind: 'shapes', periodKey, body, bytes: byteLength(body), state: 'unknown' });
  }
  out.items.sort((a, b) => a.key.localeCompare(b.key));
  return out;
}

/** CIV-437: the agency's supplemental feed URLs, from its registry config. */
export function railUrlsFor(slug: string): string[] {
  const path = resolve('config/agencies', `${slug}.json`);
  const cfg = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as { supplementalFeedUrls?: string[] } : {};
  return cfg.supplementalFeedUrls ?? [];
}

/** CIV-437: every sidecar must be rail-only, and every shapes file only hold its period's sidecar routes. */
export function railOnlyErrors(items: UploadItem[], railUrls: readonly string[]): string[] {
  const errors: string[] = [];
  if (railUrls.length === 0) return ['--rail-only: the agency has no supplemental feeds'];
  const routesByPeriod = new Map<string, Set<string>>();
  for (const i of items.filter(x => x.kind === 'sidecar')) {
    const json = JSON.parse(i.body) as { routes?: Record<string, unknown> };
    const err = checkRailOnlySidecar(json, railUrls);
    if (err) errors.push(`${i.key}: ${err}`);
    else routesByPeriod.set(i.periodKey, new Set(Object.keys(json.routes ?? {})));
  }
  for (const i of items.filter(x => x.kind === 'shapes')) {
    const own = routesByPeriod.get(i.periodKey);
    if (!own) { errors.push(`${i.key}: no rail-only sidecar for this period in the run`); continue; }
    const extra = Object.keys((JSON.parse(i.body) as { routes: Record<string, unknown> }).routes).filter(k => !own.has(k));
    if (extra.length) errors.push(`${i.key}: ${extra.length} route(s) not in the period's rail-only sidecar (first: ${extra[0]})`);
  }
  return errors;
}

function totals(items: UploadItem[]) {
  const t = { objects: items.length, bytes: 0, newObjects: 0, newBytes: 0, identicalObjects: 0, identicalBytes: 0, conflictObjects: 0, conflictBytes: 0, replaceObjects: 0, alreadyReadObjects: 0, keptObjects: 0 };
  for (const i of items) {
    t.bytes += i.bytes;
    if (i.state === 'replace') t.replaceObjects++;
    if (i.state === 'already-read') t.alreadyReadObjects++;
    if (i.state === 'kept-published') t.keptObjects++;
    if (i.state === 'new') { t.newObjects++; t.newBytes += i.bytes; }
    else if (i.state === 'identical') { t.identicalObjects++; t.identicalBytes += i.bytes; }
    else if (i.state === 'conflict') { t.conflictObjects++; t.conflictBytes += i.bytes; }
  }
  return t;
}

/** CIV-5048: the line an agency with nothing to rebuild prints, which the history-rebuild workflow lists at the end. */
export const NOTHING_TO_REBUILD = 'NOTHING TO REBUILD';

/** Whether the folder the rebuild read holds any feed zip (a missing folder holds none). */
export function hasZips(dir: string): boolean {
  return existsSync(dir) && readdirSync(dir).some(name => name.endsWith('.zip'));
}

export async function runUpload(opts: UploadRunOptions): Promise<number> {
  const log = opts.log ?? (l => console.log(l));
  const { values, bools } = parseFlags(opts.argv, ['--slug', '--dir', '--period', '--replace-approved', '--rail-only', '--zip-dir'], ['--write', '--approve-vote-reread']);
  const write = bools.has('--write');
  assertWriteGate(write, opts.env);
  const slug = values['--slug'];
  const dir = values['--dir'];
  if (!slug || !dir) throw new Error('Usage: history-v2-upload.ts --slug <slug> --dir <out-dir> [--period <periodKey>] [--write]  (exactly one agency per run)');
  if (!SLUG_RE.test(slug)) throw new Error(`--slug must be exactly one agency slug (got "${slug}")`);
  const period = values['--period'];
  if (period && !PERIOD_RE.test(period)) throw new Error(`bad --period "${period}"`);
  const ticket = values['--replace-approved'];
  const mode: ReplacementMode | null = ticket ? assertReplacementApproved(ticket, slug) : null;
  const railTicket = values['--rail-only'];
  if (railTicket && ticket) throw new Error('--rail-only and --replace-approved cannot be combined (a rail-only upload never replaces)');
  if (railTicket) assertRailOnlyApproved(railTicket, slug);

  const scan = scanLocal(dir, slug, period);
  // CIV-4374 (History B): periods whose zip the fetch picked by vote; an already re-read one is replaced only with
  // --approve-vote-reread (off by default). Periods the vote couldn't pick were never rebuilt: listed as kept.
  if (values['--zip-dir']) {
    const votes = readFetchVotes(values['--zip-dir']);
    const approved = bools.has('--approve-vote-reread');
    for (const i of scan.items) if (i.kind === 'sidecar' && votes.picked.has(i.periodKey)) i.vote = { approved };
    for (const k of votes.kept) if (!period || k.periodKey === period) log(`${KEPT_PUBLISHED}: history-v2/${slug}/${k.periodKey}.json (${k.reason}; not rebuilt)`);
  }
  if (railTicket) scan.errors.push(...railOnlyErrors(scan.items, opts.railUrls ?? railUrlsFor(slug)));
  if (scan.errors.length > 0) {
    log(`REFUSED: ${scan.errors.length} invalid local file(s); nothing was read from or written to R2:`);
    for (const e of scan.errors) log(`  ${e}`);
    return 1;
  }
  if (scan.items.length === 0 && scan.skipped.length === 0) {
    // CIV-5048 (run 48680745417): an agency whose published weeks have no archived zip has nothing to rebuild
    // (bigbluebus: "Pinned: 0 rebuilt, 9 not pinnable, 0 failed"). That isn't an error: say so and let the batch go on.
    // An empty rebuild from zips that are there is still refused.
    const zipDir = values['--zip-dir'];
    if (zipDir && !hasZips(zipDir)) {
      log(`${NOTHING_TO_REBUILD}: ${slug} (no archived zip for any of its weeks in ${resolve(zipDir)}); nothing was read from or written to R2`);
      return 0;
    }
    log(`REFUSED: no sidecars or shapes found for ${slug}${period ? ` period ${period}` : ''} under ${resolve(dir)}`);
    return 1;
  }

  const credentialed = hasR2Credentials(opts.env, 'R2_ARCHIVE_BUCKET_NAME');
  let remote: Remote | null = null;
  if (opts.makeRemote) remote = await opts.makeRemote();
  else if (write || credentialed) remote = await realRemote();

  if (remote) {
    for (const item of scan.items) {
      const existing = await remote.peek(item.key);
      item.state = existing == null ? 'new' : existing === item.body ? 'identical' : 'conflict';
      if (item.state === 'conflict' && ticket && item.kind === 'sidecar') {
        item.existing = existing!;
        item.check = checkReplacement(mode!, existing!, item.body, item.readFeed, item.vote);
        if (item.check.ok) item.state = 'replace';
        // CIV-4374: an already re-read file is skipped only when it holds exactly the rebuilt values; any difference stays a CONFLICT.
        else if (item.check.refusal === 'already-read' && sameSidecar(existing!, item.body)) item.state = 'already-read';
        // CIV-4374: an already re-read file that differs keeps its published file; only that period is skipped.
        else if (item.check.refusal === 'already-read') item.state = 'kept-published';
      }
    }
  }
  if (railTicket && remote) {
    if (!remote.list) throw new Error('--rail-only needs a remote that can list the archive');
    const inUse = periodKeysInUse((await Promise.all(periodKeyPrefixes(slug).map(p => remote!.list!(p)))).flat(), slug);
    // A file this run would write unchanged (a re-run) does not count; anything else using the key does.
    const ownIdentical = new Set(scan.items.filter(i => i.state === 'identical').map(i => i.key));
    const clashes = [...new Set(scan.items.map(i => i.periodKey))].flatMap(pk => (inUse.get(pk) ?? []).filter(k => !ownIdentical.has(k)).map(k => ({ pk, k })));
    if (clashes.length > 0) {
      log(`REFUSED (${railTicket}): ${clashes.length} archive file(s) already use a rail-only period key; nothing was written:`);
      for (const c of clashes.slice(0, 20)) log(`  ${c.pk}: ${c.k}`);
      return 1;
    }
  }

  log(write ? `WRITE: about to upload ${slug} to the PRIVATE archive bucket` : 'DRY RUN (nothing will be written)');
  if (!remote) log('remote state unknown (no credentials; dry-run listing skipped)');
  if (railTicket) log(remote ? `rail-only (${railTicket}): no other ${slug} archive file uses these period keys` : `rail-only (${railTicket}): period-key check skipped (no credentials); --write runs it`);
  for (const i of scan.items) {
    const verb = i.state === 'new' ? 'put (new)' : i.state === 'identical' ? 'no-op (identical)'
      : i.state === 'replace' ? `REPLACE (${ticket}: ${mode === 'full' ? `full, ${i.check!.changes.length} route field(s) differ` : i.check!.alreadyRead === 'adds-notrip' ? ALREADY_READ_NOTRIP_REASON : i.check!.alreadyRead === 'same-feed' ? sameFeedReason(i.check!.changes.length) : i.check!.alreadyRead === 'vote-pick' ? voteRereadReason(i.check!.changes.length) : mode === 'reread' ? `main-stretch re-read, ${i.check!.changes.filter(c => c.path.startsWith('routes.')).length} route field(s) differ` : mode === 'repick' ? `re-pick, ${i.check!.changes.filter(c => c.path === 'refDate').map(c => `refDate ${c.before} -> ${c.after}, `).join('')}${i.check!.changes.filter(c => c.path.startsWith('routes.')).length} route field(s) differ` : mode === 'add-noTripPeriods' ? 'adds the no-trips flag only' : `adds weekend fields only ${JSON.stringify(countAdded(i.check!.added))}`}; backup ${replacementBackupKey(ticket!, i.key, i.existing!)})`
      : i.state === 'already-read' ? `SKIP (${ticket}: already read under the main-stretch rule, published values equal the rebuild)`
      : i.state === 'kept-published' ? `SKIP (${ticket}: already read under the main-stretch rule; ${i.check?.reason === VOTE_PICK_NEEDS_APPROVAL ? `${VOTE_PICK_NEEDS_APPROVAL} (--approve-vote-reread)` : 'the rebuild differs'}, the published file is kept)`
      : i.state === 'conflict' ? (i.check ? `CONFLICT (${ticket} refused: ${i.check.reason})` : 'CONFLICT (differs, never overwritten)') : 'put or no-op (state unknown)';
    log(`  ${i.key}  ${i.bytes} bytes  ${verb}`);
    if ((i.state === 'conflict' || i.state === 'kept-published') && i.check) for (const c of i.check.changes.slice(0, 20)) log(`      ${c.path}: ${c.before ?? '(absent)'} -> ${c.after ?? '(absent)'}`);
    if ((i.state === 'conflict' || i.state === 'kept-published') && i.check && i.check.changes.length > 20) log(`      ... ${i.check.changes.length - 20} more`);
  }
  for (const s of scan.skipped) log(`  SKIPPED period ${s.periodKey}: ${s.reason}`);
  for (const w of scan.warnings) log(`  warning: ${w}`);
  const t = totals(scan.items);
  log(`Totals: ${t.objects} objects, ${t.bytes} bytes; new ${t.newObjects} (${t.newBytes} bytes), identical ${t.identicalObjects} (${t.identicalBytes} bytes), conflict ${t.conflictObjects} (${t.conflictBytes} bytes), ${ticket ? `replace ${t.replaceObjects}, ` : ''}${t.alreadyReadObjects ? `already read ${t.alreadyReadObjects}, ` : ''}${t.keptObjects ? `kept published ${t.keptObjects}, ` : ''}skipped periods ${scan.skipped.length}`);

  for (const k of scan.items.filter(i => i.state === 'kept-published')) log(`${KEPT_PUBLISHED}: ${k.key} (${k.check!.reason === VOTE_PICK_NEEDS_APPROVAL ? `${VOTE_PICK_NEEDS_APPROVAL}; ` : ''}${k.check!.changes.length} field(s) differ from the rebuild)`);
  const conflicts = scan.items.filter(i => i.state === 'conflict');
  if (conflicts.length > 0) {
    log(`CONFLICT: ${conflicts.length} key(s) already hold different content. Nothing was written:`);
    for (const c of conflicts) log(`  ${c.key}`);
    return 1;
  }
  if (!write) {
    log('Re-run with --write (and ATLAS_HISTORY_V2=1) to upload.');
    return 0;
  }

  let written = 0;
  let unchanged = 0;
  let replaced = 0;
  let alreadyRead = 0;
  let kept = 0;
  for (const item of scan.items) {
    if (item.state === 'identical') { unchanged++; continue; }
    if (item.state === 'already-read') { alreadyRead++; continue; }
    if (item.state === 'kept-published') { kept++; continue; }
    if (item.state === 'replace') {
      const err = await replaceOne(remote!, ticket!, item, mode!);
      if (err) {
        log(`STOPPED at ${item.key}: ${err}. ${written} written and ${replaced} replaced before it, later keys untouched.`);
        return 1;
      }
      replaced++;
      log(`  replaced ${item.key} (backup ${replacementBackupKey(ticket!, item.key, item.existing!)})`);
      continue;
    }
    const res = await remote!.sink.put(item.key, item.body);
    if (res === 'conflict') {
      log(`CONFLICT while writing ${item.key} (it changed after the check). Stopped: ${written} written before it, later keys untouched.`);
      return 1;
    }
    if (res === 'written') written++; else unchanged++;
  }
  log(`Uploaded ${slug}: ${written} written, ${unchanged} already identical${ticket ? `, ${replaced} replaced under ${ticket}` : ''}${alreadyRead ? `, ${alreadyRead} skipped as already read` : ''}${kept ? `, ${kept} kept as published (rebuild differs)` : ''}.`);
  return 0;
}

/**
 * CIV-1430: one approved replacement. Backup first (immutable: an existing backup must hold exactly the old body),
 * read the backup back, re-read the key (it must still hold the old body), write, read the new body back.
 * Returns an error message, or null when the key now holds the new body.
 */
export async function replaceOne(remote: Remote, ticket: string, item: UploadItem, mode: ReplacementMode = 'weekend'): Promise<string | null> {
  if (!remote.overwrite) return 'this remote cannot overwrite';
  const old = item.existing!;
  const check = checkReplacement(mode, old, item.body, item.readFeed, item.vote);
  if (!check.ok) return `refused: ${check.reason}`;
  const backupKey = replacementBackupKey(ticket, item.key, old);
  const backed = await remote.sink.put(backupKey, old);
  if (backed === 'conflict') return `backup key ${backupKey} already holds different content`;
  const back = await remote.peek(backupKey);
  if (back !== old) return `backup read-back mismatch at ${backupKey} (expected sha256 ${sha256Hex(old)}, got ${back == null ? 'nothing' : sha256Hex(back)})`;
  const current = await remote.peek(item.key);
  if (current !== old) return 'the key changed after the check (not the body that was checked); not replaced';
  await remote.overwrite(item.key, item.body);
  const after = await remote.peek(item.key);
  if (after !== item.body) return `read-back mismatch after writing ${item.key}; the backup ${backupKey} holds the old body`;
  return null;
}

if (isEntryPoint(import.meta.url)) {
  (async () => {
    await import('./loadEnv.js');
    process.exitCode = await runUpload({ argv: process.argv.slice(2), env: process.env });
  })().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
}
