/**
 * CIV-1430: the one approved exception to "History v2 sidecars are never overwritten".
 * (Mode 'full', 2026-11-14, also allows today's values on every route field; see APPROVED_REPLACEMENTS.)
 *
 * A published sidecar may be replaced only when the new body is the old body plus weekend fields the old one
 * did not have: Saturday/Sunday `p` (per-period values, CIV-1425) and `t` / `tp` (shared-stretch values,
 * CIV-1431). Removing those additions from the new body must give the old body back byte for byte, so every
 * weekday field, every weekend headline, every route and every top-level field (refDate, refDateQuality, ...)
 * is unchanged. Anything else is refused and reported field by field.
 *
 * Approvals are listed here by ticket, each for exactly one agency; nothing else can use the exception.
 * Pure: no R2 access.
 */
import { createHash } from 'node:crypto';
import { PERIOD_KEYS } from '../shared/config.js';
import { HISTORY_V2_READING_MAIN_STRETCH } from '../shared/historyV2.js';

/**
 * How much of a published sidecar an approval lets a replacement change:
 * - 'weekend': only added weekend p / t / tp (checkWeekendOnlyAddition);
 * - 'full': the routes object may change entirely (today's code on every field), every top-level field stays
 *   byte-identical (checkFullReplacement);
 * - 'add-noTripPeriods': only a CIV-471 noTripPeriods list added to routes that had none (checkNoTripAddition);
 * - 'repick': a re-pick with the vote picker (CIV-1313): the routes object, refDate and refDateQuality (with its
 *   pickedBy) may all change; version, slug, periodKey and every other top-level field stay (checkRepickReplacement);
 * - 'reread': a re-read under the main-stretch rule (CIV-4374): the routes object may change entirely and the new body
 *   must carry `reading` = HISTORY_V2_READING_MAIN_STRETCH where the old one did not; every other top-level field stays
 *   (checkRereadReplacement).
 */
export type ReplacementMode = 'weekend' | 'full' | 'add-noTripPeriods' | 'repick' | 'reread';

/**
 * Ticket -> the one agency slug it approves, and how much may change. CIV-1430: Ryan first chose "1" (weekend fields
 * only, 2026-11-13), then on 2026-11-14 chose to redo every MBTA period with today's code ("But 11 is more accurate
 * right?", then "1"), each file backed up first, all periods in one run ("But bunch the reruns together").
 */
export const APPROVED_REPLACEMENTS: Readonly<Record<string, { slug: string; mode: ReplacementMode }>> = {
  'CIV-1430': { slug: 'mbta', mode: 'full' },
  // CIV-1313: Ryan chose "Then redo Boston" (2026-11-19): every published MBTA period re-picked with the vote picker,
  // anchored at the zip's first full week in force, in one run; each old file backed up first.
  'CIV-1313': { slug: 'mbta', mode: 'repick' },
  // CIV-5184: TTC's Sep 2025 period (20251011) rebuilt with today's code, keeping each route's no-trip periods. Ryan, on
  // CIV-5208: "1 and next?", then "1". The run passes period=20251011, so only that one sidecar is replaced.
  'CIV-5184': { slug: 'ttc', mode: 'full' },
};

/**
 * CIV-1850: one ticket for the add-only no-trips backfill over every agency with published sidecars (manager-approved
 * pass criteria, 2026-11-18). Add-only, so it can never change a published value; Ryan's go is still needed per run.
 */
export const APPROVED_NOTRIP_ADDITIONS: Readonly<Record<string, readonly string[]>> = {
  'CIV-1850': [
    'bigbluebus', 'brampton', 'cta', 'hart', 'kingcountymetro', 'lynx', 'mbta', 'mta-bus-company', 'nyct-bus-bronx',
    'nyct-bus-brooklyn', 'nyct-bus-manhattan', 'nyct-bus-queens', 'nyct-bus-si', 'nyct-subway', 'port-authority-pa',
    'septa', 'translink', 'trimet', 'ttc', 'votran', 'winnipeg',
  ],
  // CIV-1862: the same agencies, each period re-read from a re-downloaded source feed; the flag goes only on routes the
  // pinned rebuild reproduces exactly (manager, 2026-11-18). Same add-only check.
  'CIV-1862': [
    'bigbluebus', 'brampton', 'cta', 'hart', 'kingcountymetro', 'lynx', 'mbta', 'mta-bus-company', 'nyct-bus-bronx',
    'nyct-bus-brooklyn', 'nyct-bus-manhattan', 'nyct-bus-queens', 'nyct-bus-si', 'nyct-subway', 'port-authority-pa',
    'septa', 'translink', 'trimet', 'ttc', 'votran', 'winnipeg',
  ],
};

/**
 * CIV-4374 (Ryan, 2026-12-09, pick 1): one ticket for the main-stretch re-read of every agency with published sidecars
 * ('all'), superseding "stored weeks keep the figure they were published with". Ryan's go is still needed per run.
 */
export const APPROVED_REREADS: Readonly<Record<string, 'all'>> = {
  'CIV-4374': 'all',
};

/** Weekend fields a replacement may add. */
export const ADDABLE_WEEKEND_FIELDS = ['p', 't', 'tp'] as const;
const WEEKEND_DAYS = ['sat', 'sun'] as const;

export function approvedSlugFor(ticket: string): string | null {
  return Object.prototype.hasOwnProperty.call(APPROVED_REPLACEMENTS, ticket) ? APPROVED_REPLACEMENTS[ticket].slug : null;
}

/** Throws unless `ticket` approves replacements for exactly `slug`; returns the approved mode. */
export function assertReplacementApproved(ticket: string, slug: string): ReplacementMode {
  if (Object.prototype.hasOwnProperty.call(APPROVED_NOTRIP_ADDITIONS, ticket)) {
    if (!APPROVED_NOTRIP_ADDITIONS[ticket].includes(slug)) throw new Error(`--replace-approved ${ticket} does not cover ${slug}`);
    return 'add-noTripPeriods';
  }
  if (Object.prototype.hasOwnProperty.call(APPROVED_REREADS, ticket)) return 'reread';
  const approved = approvedSlugFor(ticket);
  if (!approved) throw new Error(`--replace-approved ${ticket}: no such approval (known: ${[...Object.keys(APPROVED_REPLACEMENTS), ...Object.keys(APPROVED_REREADS)].join(', ')})`);
  if (approved !== slug) throw new Error(`--replace-approved ${ticket} covers only ${approved}, not ${slug}`);
  return APPROVED_REPLACEMENTS[ticket].mode;
}

/** One added field: route key, day and field name. */
export interface AddedField { route: string; day: 'sat' | 'sun'; field: (typeof ADDABLE_WEEKEND_FIELDS)[number] }

/** One differing field (dotted path, e.g. routes.1.rep.h or refDate), with both values as JSON (undefined = absent). */
export interface FieldChange { path: string; before?: string; after?: string }

export interface ReplacementCheck {
  /** True when the only differences are added weekend p / t / tp. */
  ok: boolean;
  /** Weekend fields the new body adds (empty when identical). */
  added: AddedField[];
  /** Every other differing field (empty when ok). */
  changes: FieldChange[];
  /** Why it was refused, one line (absent when ok). */
  reason?: string;
  /**
   * CIV-4374 (write run 49195334925): a typed refusal the upload may act on. 'already-read' = mode 'reread' and the
   * published sidecar already carries the main-stretch reading (an earlier run re-read it). The upload skips it only
   * when the published sidecar equals the rebuilt one (sameSidecar); otherwise it stays a CONFLICT.
   */
  refusal?: 'already-read';
  /**
   * CIV-4374 (option 1 picked): set on an ok check for a sidecar already re-read whose rebuild only adds no-service
   * lists (addsNoTripPeriodsOnly); the upload prints the replacement with ALREADY_READ_NOTRIP_REASON.
   * 'same-feed' (Ryan's CIV-4374 pick 1, "one rule across History"): an already re-read sidecar whose rebuild read the
   * very feed it was built from (sameFeedAsRead), so every difference comes from a later rule change; printed with
   * sameFeedReason.
   * 'vote-pick' (CIV-4374, History B): an already re-read sidecar whose zip the rebuild picked by vote (no stored hash
   * named it), replaced only under the explicit opt-in (VoteReread.approved); printed with voteRereadReason.
   */
  alreadyRead?: 'adds-notrip' | 'same-feed' | 'vote-pick';
}

/**
 * CIV-4374 (History B): a period whose zip the rebuild picked by vote (history-v2-fetch-pinned.ts pickPeriodZipByVote).
 * `approved` = the run's explicit opt-in (history-v2-upload.ts --approve-vote-reread, off by default).
 */
export interface VoteReread { approved: boolean }

/** CIV-4374: why an already re-read period whose zip was picked by vote keeps its published file without the opt-in. */
export const VOTE_PICK_NEEDS_APPROVAL = 'vote pick needs approval';

/** CIV-4374: the REPLACE reason of an already re-read period picked by vote under the opt-in. */
export function voteRereadReason(fieldsDiffer: number): string {
  return `vote pick approved, ${fieldsDiffer} field(s) differ`;
}

/** CIV-4374: the reason an already re-read sidecar that only gains no-service lists is replaced. */
export const ALREADY_READ_NOTRIP_REASON = 'already-read: adds no-service lists only';

/**
 * CIV-4374: the feed a pinned rebuild actually read for one period (backfill-history-v2.ts writes it beside the full
 * rebuild, at readFeedPath): the feed set hash of the zips read (historyFeedSha256: main, then supplementals) and the
 * main zip's own sha256. A rebuilt sidecar can't say this itself: a pinned rebuild copies the published top-level
 * fields, feedSha256 included.
 */
export interface ReadFeed { feedSha256: string; mainZipSha256: string }

/** CIV-4374: where the read-feed record of a period sits, relative to the full-rebuild dir. */
export function readFeedPath(slug: string, periodKey: string): string {
  return `history-v2-read/${slug}/${periodKey}.json`;
}

const SHA256_RE = /^[0-9a-f]{64}$/;

/** CIV-4374: a read-feed record parsed, or null when it isn't one (each hash a 64-hex sha256). */
export function parseReadFeed(body: string): ReadFeed | null {
  try {
    const o = JSON.parse(body) as Partial<ReadFeed>;
    return typeof o.feedSha256 === 'string' && SHA256_RE.test(o.feedSha256) && typeof o.mainZipSha256 === 'string' && SHA256_RE.test(o.mainZipSha256)
      ? { feedSha256: o.feedSha256, mainZipSha256: o.mainZipSha256 } : null;
  } catch { return null; }
}

/**
 * CIV-4374: whether the stored sidecar was built from the very feed the rebuild read. Its mainZipSha256 when recorded
 * must equal the main zip read, and its feedSha256 when recorded must equal the feed set read (supplementals
 * included); at least one must be recorded. No hash on the stored file, or no record of what was read = not proven.
 */
export function sameFeedAsRead(stored: Record<string, unknown>, read: ReadFeed | null | undefined): boolean {
  if (!read) return false;
  const main = typeof stored.mainZipSha256 === 'string' ? stored.mainZipSha256 : undefined;
  const set = typeof stored.feedSha256 === 'string' ? stored.feedSha256 : undefined;
  if (main === undefined && set === undefined) return false;
  return (main === undefined || main === read.mainZipSha256) && (set === undefined || set === read.feedSha256);
}

/** CIV-4374: the REPLACE reason of an already re-read period whose rebuild read the same feed (the upload prefixes the ticket). */
export function sameFeedReason(fieldsDiffer: number): string {
  return `same feed, later rules; ${fieldsDiffer} field(s) differ`;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every leaf (or type-changing node) that differs between two JSON values, as dotted paths. */
export function diffJson(a: unknown, b: unknown, path = ''): FieldChange[] {
  if (isObj(a) && isObj(b)) {
    const out: FieldChange[] = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out.push(...diffJson(a[k], b[k], path ? `${path}.${k}` : k));
    return out;
  }
  const ja = a === undefined ? undefined : JSON.stringify(a);
  const jb = b === undefined ? undefined : JSON.stringify(b);
  return ja === jb ? [] : [{ path: path || '(root)', ...(ja !== undefined ? { before: ja } : {}), ...(jb !== undefined ? { after: jb } : {}) }];
}

/**
 * CIV-5209: both bodies parsed, each a sidecar (an object with a routes object), as every check below needs them; else
 * the failed check to return (not JSON, or not a sidecar with the differences listed).
 */
function readSidecars(oldBody: string, newBody: string): { oldJson: Obj & { routes: Obj }; newJson: Obj & { routes: Obj } } | ReplacementCheck {
  let oldJson: unknown;
  let newJson: unknown;
  try { oldJson = JSON.parse(oldBody); newJson = JSON.parse(newBody); } catch {
    return { ok: false, added: [], changes: [], reason: 'not valid JSON' };
  }
  if (!isObj(oldJson) || !isObj(newJson) || !isObj(oldJson.routes) || !isObj(newJson.routes)) {
    return { ok: false, added: [], changes: diffJson(oldJson, newJson), reason: 'not a sidecar (no routes object)' };
  }
  return { oldJson: oldJson as Obj & { routes: Obj }, newJson: newJson as Obj & { routes: Obj } };
}

/**
 * Check a replacement: strip from the new body the weekend fields the old body lacks, and require the result to be
 * the old body byte for byte. Works on the raw bodies so key order and number formatting count too.
 */
export function checkWeekendOnlyAddition(oldBody: string, newBody: string): ReplacementCheck {
  const read = readSidecars(oldBody, newBody);
  if ('ok' in read) return read;
  const { oldJson, newJson } = read;
  const stripped = JSON.parse(newBody) as Obj;
  const strippedRoutes = stripped.routes as Obj;
  const oldRoutes = oldJson.routes as Obj;
  const added: AddedField[] = [];
  for (const [route, rec] of Object.entries(strippedRoutes)) {
    const before = oldRoutes[route];
    if (!isObj(rec) || !isObj(before)) continue;
    for (const day of WEEKEND_DAYS) {
      const nd = rec[day];
      const od = before[day];
      if (!isObj(nd) || !isObj(od)) continue;
      for (const field of ADDABLE_WEEKEND_FIELDS) {
        if (nd[field] !== undefined && od[field] === undefined) { delete nd[field]; added.push({ route, day, field }); }
      }
    }
  }
  if (JSON.stringify(stripped) === oldBody) return { ok: true, added, changes: [] };
  const changes = diffJson(oldJson, newJson).filter(c => !added.some(a => c.path === `routes.${a.route}.${a.day}.${a.field}` || c.path.startsWith(`routes.${a.route}.${a.day}.${a.field}.`)));
  return {
    ok: false,
    added,
    changes,
    reason: changes.length > 0
      ? `${changes.length} field(s) other than added weekend p/t/tp differ (first: ${changes[0].path})`
      : 'bytes differ outside the added weekend fields (key order or number formatting)',
  };
}

/**
 * A full replacement (mode 'full'): the routes object may differ in any way, but every top-level field other than
 * `routes` (version, slug, periodKey, refDate, refDateQuality, ...) must be byte-identical, in the same order, so the
 * period, its reference date and its quality record never move. `changes` lists every differing route field.
 */
export function checkFullReplacement(oldBody: string, newBody: string): ReplacementCheck {
  const read = readSidecars(oldBody, newBody);
  if ('ok' in read) return read;
  const { oldJson, newJson } = read;
  const changes = diffJson(oldJson, newJson);
  const withoutRoutes = (o: Obj) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'routes' ? null : v])));
  if (withoutRoutes(oldJson) !== withoutRoutes(newJson)) {
    const top = changes.filter(c => !c.path.startsWith('routes.') && c.path !== 'routes');
    return { ok: false, added: [], changes: top, reason: top.length ? `a top-level field differs (first: ${top[0].path})` : 'top-level fields are in a different order' };
  }
  return { ok: true, added: [], changes };
}

/**
 * A re-pick (mode 'repick', CIV-1313): the week read changes, so `refDate` and `refDateQuality` (which carries
 * `pickedBy` and `weekStart`) may differ, and so may every route. Every other top-level field (version, slug,
 * periodKey, supplementalRoutes, feedSha256, ...) must be the same, in any order. The new body must say it was
 * picked by vote with a week start, so a re-pick can never write a file the old picker made.
 */
export function checkRepickReplacement(oldBody: string, newBody: string): ReplacementCheck {
  const read = readSidecars(oldBody, newBody);
  if ('ok' in read) return read;
  const { oldJson, newJson } = read;
  const changes = diffJson(oldJson, newJson);
  const MAY_CHANGE = new Set(['routes', 'refDate', 'refDateQuality']);
  const rest = (o: Obj) => JSON.stringify(Object.keys(o).filter(k => !MAY_CHANGE.has(k)).sort().map(k => [k, o[k]]));
  if (rest(oldJson) !== rest(newJson)) {
    const top = changes.filter(c => !/^(routes|refDate|refDateQuality)(\.|$)/.test(c.path));
    return { ok: false, added: [], changes: top, reason: `a top-level field other than refDate and refDateQuality differs (first: ${top[0]?.path ?? 'unknown'})` };
  }
  const q = newJson.refDateQuality;
  if (typeof newJson.refDate !== 'string' || !isObj(q) || q.pickedBy !== 'vote' || typeof q.weekStart !== 'string') {
    return { ok: false, added: [], changes: [], reason: 'the new file is not stamped as picked by vote (refDateQuality.pickedBy and weekStart)' };
  }
  return { ok: true, added: [], changes };
}

/**
 * A main-stretch re-read (mode 'reread', CIV-4374): the routes may change entirely. The new body must carry
 * `reading` = HISTORY_V2_READING_MAIN_STRETCH and the old body must not (a file already re-read is refused, so a run
 * can be repeated safely). Every other top-level field (refDate, refDateQuality, feedSha256, ...) must be the same, in any order.
 * A file already re-read is replaced only when the rebuild only adds no-service lists, or (Ryan's pick 1, "one rule
 * across History") when `readFeed` proves the rebuild read the feed it was built from (sameFeedAsRead) and every
 * top-level field other than the routes is unchanged: then each difference is a later rule change.
 * CIV-4374 (History B): when the rebuild picked the zip by vote (`vote`), a file already re-read is never replaced by
 * those rules; it is kept (VOTE_PICK_NEEDS_APPROVAL) unless `vote.approved`, and then replaced when only routes differ.
 */
export function checkRereadReplacement(oldBody: string, newBody: string, readFeed?: ReadFeed | null, vote?: VoteReread | null): ReplacementCheck {
  const read = readSidecars(oldBody, newBody);
  if ('ok' in read) return read;
  const { oldJson, newJson } = read;
  if (oldJson.reading === HISTORY_V2_READING_MAIN_STRETCH) {
    const changes = diffJson(oldJson, newJson);
    if (vote && changes.length > 0) {
      if (vote.approved && changes.every(c => c.path.startsWith('routes.'))) return { ok: true, added: [], changes, alreadyRead: 'vote-pick' };
      return { ok: false, added: [], changes, reason: vote.approved ? 'the published sidecar is already read under the main-stretch rule' : VOTE_PICK_NEEDS_APPROVAL, refusal: 'already-read' };
    }
    if (changes.length > 0 && addsNoTripPeriodsOnly(oldJson, newJson)) return { ok: true, added: [], changes, alreadyRead: 'adds-notrip' };
    if (changes.length > 0 && changes.every(c => c.path.startsWith('routes.')) && sameFeedAsRead(oldJson, readFeed)) return { ok: true, added: [], changes, alreadyRead: 'same-feed' };
    return { ok: false, added: [], changes, reason: 'the published sidecar is already read under the main-stretch rule', refusal: 'already-read' };
  }
  if (oldJson.reading !== undefined) return { ok: false, added: [], changes: [], reason: 'the published sidecar carries an unknown reading' };
  if (newJson.reading !== HISTORY_V2_READING_MAIN_STRETCH) return { ok: false, added: [], changes: [], reason: 'the new file is not stamped as read under the main-stretch rule (reading)' };
  const changes = diffJson(oldJson, newJson);
  const MAY_CHANGE = new Set(['routes', 'reading']);
  const rest = (o: Obj) => JSON.stringify(Object.keys(o).filter(k => !MAY_CHANGE.has(k)).sort().map(k => [k, o[k]]));
  if (rest(oldJson) !== rest(newJson)) {
    const top = changes.filter(c => !/^(routes|reading)(\.|$)/.test(c.path));
    return { ok: false, added: [], changes: top, reason: `a top-level field other than routes and reading differs (first: ${top[0]?.path ?? 'unknown'})` };
  }
  return { ok: true, added: [], changes: changes.filter(c => c.path !== 'reading') };
}

/**
 * CIV-4374: whether a published sidecar and a rebuilt one hold the same values: every field at every depth, with no
 * field ignored. A sidecar carries no generation timestamp or other per-run field (HistoryV2Sidecar), and a pinned
 * rebuild copies every top-level field from the published file (backfill-history-v2.ts), so any differing value is a
 * real difference. Only object key order and JSON formatting are not compared; array order is. Unparsable = not equal.
 */
export function sameSidecar(publishedBody: string, rebuiltBody: string): boolean {
  let a: unknown;
  let b: unknown;
  try { a = JSON.parse(publishedBody); b = JSON.parse(rebuiltBody); } catch { return false; }
  return diffJson(a, b).length === 0;
}

/**
 * True when `after` is `before` with entries added and nothing changed or removed: `before` absent, or both arrays with
 * every `before` entry still in `after` (no repeats in `after`), or both objects with every `before` key kept that way.
 * Any other pair must be identical.
 */
function isAddOnly(before: unknown, after: unknown): boolean {
  if (before === undefined) return after !== undefined;
  if (Array.isArray(before) && Array.isArray(after)) {
    const a = after.map(v => JSON.stringify(v));
    return new Set(a).size === a.length && before.every(v => a.includes(JSON.stringify(v)));
  }
  if (isObj(before) && isObj(after)) return Object.keys(before).every(k => isAddOnly(before[k], after[k]));
  return diffJson(before, after).length === 0;
}

/**
 * CIV-4374 (option 1 picked): the only difference between two sidecars is added noTripPeriods: routes gaining the field,
 * or new keys or entries inside it. Every other value at every depth (each figure, every top-level field, the route set)
 * is identical; a changed or removed noTripPeriods entry is not an addition.
 */
export function addsNoTripPeriodsOnly(oldJson: Obj, newJson: Obj): boolean {
  if (!isObj(oldJson.routes) || !isObj(newJson.routes)) return false;
  const top = (o: Obj) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'routes'));
  if (diffJson(top(oldJson), top(newJson)).length > 0) return false;
  const oldRoutes = oldJson.routes;
  const newRoutes = newJson.routes;
  const keys = Object.keys(oldRoutes);
  if (keys.length !== Object.keys(newRoutes).length || keys.some(k => !Object.prototype.hasOwnProperty.call(newRoutes, k))) return false;
  for (const k of keys) {
    const o = oldRoutes[k];
    const n = newRoutes[k];
    if (!isObj(o) || !isObj(n)) { if (diffJson(o, n).length > 0) return false; continue; }
    const { noTripPeriods: oList, ...oRest } = o;
    const { noTripPeriods: nList, ...nRest } = n;
    if (diffJson(oRest, nRest).length > 0) return false;
    if (oList === undefined && nList === undefined) continue;
    if (!isAddOnly(oList, nList)) return false;
  }
  return true;
}

/** The check an approval's mode applies. */
export function checkReplacement(mode: ReplacementMode, oldBody: string, newBody: string, readFeed?: ReadFeed | null, vote?: VoteReread | null): ReplacementCheck {
  if (mode === 'reread') return checkRereadReplacement(oldBody, newBody, readFeed, vote);
  if (mode === 'repick') return checkRepickReplacement(oldBody, newBody);
  if (mode === 'add-noTripPeriods') return checkNoTripAddition(oldBody, newBody);
  return mode === 'full' ? checkFullReplacement(oldBody, newBody) : checkWeekendOnlyAddition(oldBody, newBody);
}

const blankValue = (v: unknown) => v === null || v === undefined;

/**
 * CIV-1850 (mode 'add-noTripPeriods'): the new sidecar is the old one plus a noTripPeriods list on some routes, and
 * nothing else. The old body must be compact and hold no noTripPeriods anywhere; each added list is non-empty, of
 * known periods, no repeats, and only on periods the route shows no number for (rep.p and rep.tp blank). Removing
 * the added lists must give the old body back byte for byte.
 */
export function checkNoTripAddition(oldBody: string, newBody: string): ReplacementCheck {
  const read = readSidecars(oldBody, newBody);
  if ('ok' in read) return read;
  const { oldJson, newJson } = read;
  if (JSON.stringify(oldJson) !== oldBody) return { ok: false, added: [], changes: [], reason: 'the published sidecar is not compact JSON' };
  if (Object.values(oldJson.routes).some(r => isObj(r) && r.noTripPeriods !== undefined)) {
    return { ok: false, added: [], changes: [], reason: 'the published sidecar already records noTripPeriods' };
  }
  const stripped = JSON.parse(newBody) as Obj;
  for (const [route, rec] of Object.entries(stripped.routes as Obj)) {
    if (!isObj(rec) || rec.noTripPeriods === undefined) continue;
    const list = rec.noTripPeriods;
    if (!Array.isArray(list) || list.length === 0 || list.some(p => !(PERIOD_KEYS as readonly unknown[]).includes(p)) || new Set(list).size !== list.length) {
      return { ok: false, added: [], changes: [], reason: `routes.${route}.noTripPeriods must be a non-empty list of known periods` };
    }
    const rep = isObj(rec.rep) ? rec.rep : {};
    const p = isObj(rep.p) ? rep.p : {};
    const tp = isObj(rep.tp) ? rep.tp : {};
    const valued = (list as string[]).filter(k => !blankValue(p[k]) || !blankValue(tp[k]));
    if (valued.length) return { ok: false, added: [], changes: [], reason: `routes.${route} flags ${valued.join(', ')} but shows a number there` };
    delete rec.noTripPeriods;
  }
  if (JSON.stringify(stripped) === oldBody) return { ok: true, added: [], changes: [] };
  const changes = diffJson(oldJson, newJson).filter(c => !/^routes\.[^.]+\.noTripPeriods/.test(c.path));
  return { ok: false, added: [], changes, reason: changes.length ? `a field other than noTripPeriods differs (first: ${changes[0].path})` : 'bytes differ outside the added noTripPeriods (key order or number formatting)' };
}

export function sha256Hex(body: string): string {
  return createHash('sha256').update(body, 'utf8').digest('hex');
}

/**
 * The immutable backup key of a replaced sidecar: under its own prefix (never listed by build-history, which reads
 * history-v2/), by ticket, with the old body's hash so two different old bodies can never share a key.
 */
export function replacementBackupKey(ticket: string, key: string, oldBody: string): string {
  const rest = key.replace(/^history-v2\//, '');
  return `history-v2-replaced/${ticket}/${rest.replace(/\.json$/, '')}.${sha256Hex(oldBody).slice(0, 16)}.json`;
}

/** Counts of added fields by day and field, e.g. {"sat.p": 120, "sat.tp": 31}. */
export function countAdded(added: AddedField[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of added) out[`${a.day}.${a.field}`] = (out[`${a.day}.${a.field}`] ?? 0) + 1;
  return out;
}

/** A weekend day the merge left alone, and why. */
export interface MergeSkip { route: string; day: 'sat' | 'sun'; reason: string }

export interface WeekendMerge {
  /** The published body with only the rebuilt weekend p / t / tp added. */
  body: string;
  added: AddedField[];
  skipped: MergeSkip[];
}

const headlineKey = (d: Obj): string => d.none === true ? 'none' : d.lim === true ? 'lim' : typeof d.h === 'number' ? `h:${d.h}` : 'blank';

/**
 * CIV-1430 (option 1): keep every byte of the published sidecar and add ONLY the rebuilt weekend fields p, t and tp.
 * A field is added to a published Saturday/Sunday only when the published day lacks it, the rebuilt day has it, and
 * both days have the same headline (same h, or both limited); t / tp only beside a number. Routes, days and every other
 * field come from the published file; rebuilt-only routes and days are ignored. Anything not added is listed in
 * `skipped` with a reason. The result passes checkWeekendOnlyAddition against the published body by construction.
 */
export function mergeWeekendFields(publishedBody: string, rebuiltRoutes: Record<string, unknown>): WeekendMerge {
  const out = JSON.parse(publishedBody) as Obj;
  if (!isObj(out.routes)) throw new Error('published sidecar has no routes object');
  if (JSON.stringify(out) !== publishedBody) throw new Error('published sidecar is not in the compact form JSON.stringify writes; a merge could not keep its bytes');
  const added: AddedField[] = [];
  const skipped: MergeSkip[] = [];
  for (const [route, rec] of Object.entries(out.routes as Obj)) {
    if (!isObj(rec)) continue;
    const re = rebuiltRoutes[route];
    for (const day of WEEKEND_DAYS) {
      const pd = rec[day];
      if (!isObj(pd)) continue;
      const rd = isObj(re) ? re[day] : undefined;
      if (!isObj(rd)) { skipped.push({ route, day, reason: isObj(re) ? 'no rebuilt value for this day' : 'route not in the rebuild' }); continue; }
      if (headlineKey(pd) !== headlineKey(rd)) { skipped.push({ route, day, reason: `headline differs (published ${headlineKey(pd)}, rebuilt ${headlineKey(rd)})` }); continue; }
      if (pd.none === true) continue;
      for (const field of ADDABLE_WEEKEND_FIELDS) {
        if (rd[field] === undefined || pd[field] !== undefined) continue;
        if (field !== 'p' && typeof pd.h !== 'number') continue;
        pd[field] = rd[field];
        added.push({ route, day, field });
      }
    }
  }
  return { body: JSON.stringify(out), added, skipped };
}
