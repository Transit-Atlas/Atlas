/**
 * CIV-5570: the weekly roll-up's pure parts: the Monday to Sunday week in Toronto, the sum of one week's change records,
 * and the counting rules for the corrections that come from git and GitHub (the same rules as the 2026-12-14 study).
 */
import type { ChangeRecord } from './changeRecord.js';

const TORONTO = 'America/Toronto';

export interface Week {
  /** ISO week label, e.g. 2026-W50. */
  label: string;
  /** Monday and Sunday, YYYY-MM-DD, Toronto dates. */
  startDate: string;
  endDate: string;
  /** The instants the week covers: start inclusive (Monday 00:00 Toronto), end exclusive (next Monday 00:00 Toronto). */
  start: Date;
  end: Date;
}

function torontoParts(instant: Date): { ymd: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TORONTO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(instant).map(p => [p.type, p.value]));
  return { ymd: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** The instant of 00:00 Toronto on a YYYY-MM-DD date (daylight saving included). */
function torontoMidnight(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  // Midnight Toronto is 04:00 or 05:00 UTC; take the one that reads as hour 0 there.
  for (const hour of [4, 5]) {
    const candidate = new Date(Date.UTC(y, m - 1, d, hour));
    const local = torontoParts(candidate);
    if (local.ymd === ymd && local.hour === 0) return candidate;
  }
  throw new Error(`No Toronto midnight for ${ymd}`);
}

const addDays = (ymd: string, days: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** The ISO week label of a date (the week's Thursday decides the year). */
export function isoWeekLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = (date.getUTCDay() + 6) % 7; // Monday 0
  const thursday = new Date(Date.UTC(y, m - 1, d - dow + 3));
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / 86400000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** The Monday to Sunday week (Toronto) that holds `instant`. */
export function weekContaining(instant: Date): Week {
  const today = torontoParts(instant).ymd;
  const [y, m, d] = today.split('-').map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const startDate = addDays(today, -dow);
  return { label: isoWeekLabel(startDate), startDate, endDate: addDays(startDate, 6), start: torontoMidnight(startDate), end: torontoMidnight(addDays(startDate, 7)) };
}

/** The last full week before the one `instant` is in: what a Monday morning run rolls up. */
export function previousWeek(instant: Date): Week {
  return weekContaining(new Date(weekContaining(instant).start.getTime() - 3600_000));
}

/** A week named by label (2026-W50) or by any date in it (2026-12-09). */
export function parseWeek(text: string): Week {
  const label = /^(\d{4})-W(\d{2})$/.exec(text);
  if (!label) return weekContaining(torontoMidnight(text));
  const jan4 = new Date(Date.UTC(Number(label[1]), 0, 4));
  const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000 + (Number(label[2]) - 1) * 7 * 86400000);
  return weekContaining(torontoMidnight(monday.toISOString().slice(0, 10)));
}

export interface LineTotals { added: number; removed: number; changed: number; net: number }

export interface WeeklyChanges {
  releases: number;
  agenciesChanged: number;
  scheduleChanges: { agencies: number } & LineTotals;
  atlasFixes: { agencies: number } & LineTotals;
  unknownCause: { agencies: number } & LineTotals;
  total: LineTotals;
}

/** Sum the week's records. An agency counts once however many releases changed it; its cause is "schedule" if any release brought a new feed for it. */
export function rollupRecords(records: ChangeRecord[], week: Pick<Week, 'start' | 'end'>): WeeklyChanges {
  const inWeek = records.filter(r => { const at = new Date(r.at); return at >= week.start && at < week.end; });
  const empty = (): { agencies: Set<string> } & LineTotals => ({ agencies: new Set(), added: 0, removed: 0, changed: 0, net: 0 });
  const groups = { schedule: empty(), fix: empty(), unknown: empty() };
  const cause = new Map<string, keyof typeof groups>();
  const rank = { schedule: 3, fix: 2, unknown: 1 } as const;
  for (const record of inWeek) for (const a of record.agencies) {
    const kind = a.feedChanged === true ? 'schedule' : a.feedChanged === false ? 'fix' : 'unknown';
    const known = cause.get(a.slug);
    if (!known || rank[kind] > rank[known]) cause.set(a.slug, kind);
  }
  const total: LineTotals = { added: 0, removed: 0, changed: 0, net: 0 };
  for (const record of inWeek) for (const a of record.agencies) {
    const group = groups[cause.get(a.slug)!];
    for (const target of [group, total]) { target.added += a.added; target.removed += a.removed; target.changed += a.changed.total; target.net += a.added - a.removed; }
  }
  for (const [slug, kind] of cause) groups[kind].agencies.add(slug);
  const shape = (g: ReturnType<typeof empty>) => ({ agencies: g.agencies.size, added: g.added, removed: g.removed, changed: g.changed, net: g.net });
  return {
    releases: inWeek.length,
    agenciesChanged: cause.size,
    scheduleChanges: shape(groups.schedule),
    atlasFixes: shape(groups.fix),
    unknownCause: shape(groups.unknown),
    total,
  };
}

// ── Corrections from git and GitHub (study rules) ──────────────────────────────

/** The branch prefixes whose merges are fixes: fix, data, data2, data3..., pipeline, mcp. */
const FIX_PREFIX = /^(?:fix|data\d*|pipeline|mcp)$/;

/** The branch prefix of a merge commit subject ("Merge fix/civ-1-x (CIV-1: ...)" is "fix"), or null for other merges. */
export function mergePrefix(subject: string): string | null {
  const match = /^Merge (?:branch )?'?([a-z0-9]+)\//i.exec(subject);
  return match && match[1] !== 'origin' ? match[1].toLowerCase() : null;
}

export const isFixPrefix = (prefix: string | null): boolean => prefix !== null && FIX_PREFIX.test(prefix);

/** Whether a merge's changed files touch pipeline-side code or the MCP (the study's split of what "fix" means). */
export function codeTouched(files: readonly string[]): { pipeline: boolean; mcp: boolean } {
  return {
    pipeline: files.some(f => /^(?:pipeline\/|shared\/rules\/|scripts\/audit\/)/.test(f)),
    mcp: files.some(f => /^(?:mcp\/|workers\/atlas-mcp\/)/.test(f)),
  };
}

export interface HoldEntry { slug: string; check: string; firstHeld: string; outcome?: string }

/** Release-gate holds first caught in the week (firstHeld is a Toronto date). */
export function countHolds(holds: readonly HoldEntry[], week: Pick<Week, 'startDate' | 'endDate'>): { entries: number; agencies: number; byCheck: Record<string, number> } {
  const inWeek = holds.filter(h => h.firstHeld >= week.startDate && h.firstHeld <= week.endDate);
  const byCheck: Record<string, number> = {};
  for (const h of inWeek) byCheck[h.check] = (byCheck[h.check] ?? 0) + 1;
  return { entries: inWeek.length, agencies: new Set(inWeek.map(h => h.slug)).size, byCheck };
}

/** Commits under config/agencies/ that a person or chat made: the weekly feed-refresh bot is left out. Small ones are hand-set fixes. */
export const SMALL_SETTINGS_COMMIT_FILES = 20;
const BOT_SUBJECT = /^chore: weekly GTFS feed refresh/;

/** Count them from `git log --format=%x1e%s --name-only -- config/agencies/` output. */
export function countSettingsCommits(log: string): { commits: number; small: number; bulk: number; files: number } {
  let small = 0, bulk = 0;
  const files = new Set<string>();
  for (const entry of log.split('\x1e').map(e => e.trim()).filter(Boolean)) {
    const [subject, ...names] = entry.split('\n').map(l => l.trim()).filter(Boolean);
    if (BOT_SUBJECT.test(subject)) continue;
    if (names.length < SMALL_SETTINGS_COMMIT_FILES) { small++; names.forEach(n => files.add(n)); } else bulk++;
  }
  return { commits: small + bulk, small, bulk, files: files.size };
}
