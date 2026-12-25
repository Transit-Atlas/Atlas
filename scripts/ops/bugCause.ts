/**
 * CIV-7185 (Strategy's Cause: spec): the two lines a bug's description carries, and what the bugs that share a cause say
 * together. Pure; bugCauseFetch.ts reads the trackers.
 *
 *   Cause: <group> · <file>:<function> · <a few plain words>     (or "Cause: not traced" when filing)
 *   Scope: <route, agency, group or every agency> · <what changed> · <how many changed outside the target>
 */

/** The one list of groups: every reader, message and rule text takes them from here. */
export const CAUSE_GROUPS = {
  'own buses': "buses missing from a line, or another line's buses counted, reads at the wrong stop and arrivals counted as departures included",
  'two places': 'two screens or files work out the same thing differently',
  'day or direction': 'the wrong day, night or direction taken from the timetable',
  words: "the figure is right, but the sentence can't say it",
  feed: "the agency's own data is wrong",
  display: 'layout, colour, hover or drawing',
  other: 'none of these',
} as const;
type CauseGroup = keyof typeof CAUSE_GROUPS;
const isCauseGroup = (g: string): g is CauseGroup => Object.hasOwn(CAUSE_GROUPS, g);

interface Place { file: string; fn: string }
export type Cause = { traced: true; group: string; place: Place; words: string } | { traced: false };

export interface CauseBug {
  /** "#1234", "CIV-1234", or both when one bug is in both trackers. */
  id: string;
  title: string;
  status: 'open' | 'fixed' | 'not planned' | 'duplicate';
  created: string;
  closed: string | null;
  cause: Cause | null;
  scope: string | null;
}

/** A line as typed: list marks, bold, code marks, links and Linear's backslashes off. */
const plain = (line: string): string => line.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`\\]/g, '').replace(/^\s*[->]\s+/, '').trim();

const parts = (text: string): string[] => text.split(/\s*·\s*/).map(p => p.trim());

/** "shared/rowTrips.ts:rowBuses" (a trailing "()" allowed), or null. */
function parsePlace(text: string): Place | null {
  const m = /^([\w./-]+\.\w+):([\w$.#-]+)(?:\(\))?$/.exec(text.trim());
  return m ? { file: m[1], fn: m[2] } : null;
}

/** The same function: a bare file name matches its full path, two paths must agree. */
const samePlace = (a: Place, b: Place): boolean =>
  a.fn === b.fn && (a.file === b.file || a.file.endsWith(`/${b.file}`) || b.file.endsWith(`/${a.file}`));

/**
 * The Cause: line and the Scope: line after it. The last traced cause wins over "not traced", as the fixer may add the real
 * one below. A "Cause:" that is only prose isn't the line, so it reads as none.
 */
export function parseCauseLines(description: string | null): { cause: Cause | null; scope: string | null } {
  const lines = (description ?? '').split('\n').map(plain);
  let cause: Cause | null = null;
  let at = -1;
  lines.forEach((line, i) => {
    const text = /^Cause:\s*(.+)$/i.exec(line)?.[1];
    if (!text) return;
    if (/^not traced\.?$/i.test(text)) { if (!cause) { cause = { traced: false }; at = i; } return; }
    const [group, where, ...words] = parts(text);
    const place = parsePlace(where ?? '');
    if (place) { cause = { traced: true, group: group.toLowerCase(), place, words: words.join(' · ') }; at = i; }
  });
  const scope = at < 0 ? null : lines.slice(at + 1).map(l => /^Scope:\s*(.+)$/i.exec(l)?.[1]).find(Boolean) ?? null;
  return { cause, scope };
}

/** "rowTrips.ts:rowBuses", with its group before it when only that group is asked for. */
export function parseCauseQuery(text: string): { group: string | null; place: Place } | null {
  const p = parts(text);
  const place = parsePlace(p.at(-1) ?? '');
  if (!place || p.length > 2) return null;
  const group = p.length === 2 ? p[0].toLowerCase() : null;
  return group && !isCauseGroup(group) ? null : { group, place };
}

const TORONTO = 'America/Toronto';
function day(iso: string, now: Date): string {
  const year = (d: Date) => d.toLocaleDateString('en-US', { timeZone: TORONTO, year: 'numeric' });
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { timeZone: TORONTO, month: 'short', day: 'numeric', ...(year(d) === year(now) ? {} : { year: 'numeric' }) });
}

const STATUS_WORDS = { open: 'open since', fixed: 'fixed', 'not planned': 'closed as not planned', duplicate: 'closed as a duplicate' } as const;

const RECENT_DAYS = 90;
/** How many recent bugs one cause may already have before the next is a pattern, not a bug to fix alone. */
const EARLIER_BUGS = 2;
const thirdBugLine = (n: number): string => `This is bug ${n} with this cause. Don't build a fix for it alone. Send Strategy the list.`;
export const THIRD_BUG_EXCEPTION = 'The one exception: a small fix for a card that overstates service can go ahead. Still send Strategy the list.';

/** Bugs sorted by cause from their titles only (CIV-7183): background, with no function, never counted. A line starts with #N or CIV-N. */
export interface SortedBug { id: string; group: string }
export function parseSorted(text: string): SortedBug[] {
  return text.split('\n').filter(l => /^(?:#\d|[A-Z])/.test(l)).map(l => l.split('\t')).map(([id, group]) => ({ id: id.trim(), group: (group ?? '').trim() }));
}

interface CauseAnswer { lines: string[]; found: number }

/**
 * What `find-rule --cause` prints. `failures` names each tracker that couldn't be read: with one, the answer never says
 * there are no earlier bugs. `self` is the bug being worked on, when it is already filed, so it isn't counted against itself.
 */
export function causeAnswer(bugs: readonly CauseBug[], query: { group: string | null; place: Place }, { failures = [], self = null, sorted = [], now = new Date() }: { failures?: readonly string[]; self?: string | null; sorted?: readonly SortedBug[]; now?: Date } = {}): CauseAnswer {
  const name = `${query.group ? `${query.group} · ` : ''}${query.place.file}:${query.place.fn}`;
  const isSelf = (b: CauseBug) => self != null && b.id.split(' / ').includes(self);
  const found = bugs.flatMap(b => b.cause?.traced && samePlace(b.cause.place, query.place) && (!query.group || b.cause.group === query.group) && !isSelf(b) ? [{ ...b, cause: b.cause }] : [])
    .sort((a, b) => b.created.localeCompare(a.created));
  const lines = failures.map(f => `WARNING: ${f}. Bugs with this cause may be missing below.`);
  if (!found.length) lines.push(failures.length ? `Couldn't check for earlier bugs with this cause: ${name}. Try again before you build.` : `No earlier bugs with this cause: ${name}.`);
  else {
    const count = (s: CauseBug['status']) => found.filter(b => b.status === s).length;
    const split = (['open', 'fixed', 'not planned', 'duplicate'] as const).filter(count).map(s => `${count(s)} ${s}`).join(', ');
    lines.push(`${found.length} ${found.length === 1 ? 'bug' : 'bugs'} with this cause: ${name} (${split})`);
  }
  for (const b of found) {
    const { group, place } = b.cause;
    lines.push(`${b.id} · ${STATUS_WORDS[b.status]} ${day(b.status === 'open' ? b.created : b.closed ?? b.created, now)} · ${group}${isCauseGroup(group) ? '' : ' (not a known group)'} · ${place.file}:${place.fn} · ${b.title}`);
    lines.push(`   Scope: ${b.scope ?? 'not recorded'}`);
  }
  // Three of one group and place; a group by itself never sets it off.
  const from = now.getTime() - RECENT_DAYS * 86_400_000;
  const recent = found.filter(b => (b.status === 'open' || b.status === 'fixed') && Date.parse(b.created) >= from);
  const groups = [...new Set(recent.map(b => b.cause.group))].filter(isCauseGroup);
  const third = groups.flatMap(g => {
    const n = recent.filter(b => b.cause.group === g).length;
    return n >= EARLIER_BUGS ? [`${query.group ? '' : `If yours is ${g} too: `}${thirdBugLine(n + 1)}`] : [];
  });
  if (third.length) {
    lines.push(...third, THIRD_BUG_EXCEPTION);
    if (!self) lines.push('This counts yours as a new one. If yours is in the list above, add --for and its number.');
  }
  const background = sorted.filter(s => groups.concat(query.group && isCauseGroup(query.group) ? [query.group] : []).includes(s.group as CauseGroup));
  if (background.length) lines.push(`Background only, sorted from the title, not traced, not counted: ${background.length} older bugs (${background.slice(0, 12).map(s => `${s.id} ${s.group}`).join(', ')}${background.length > 12 ? ', …' : ''})`);
  return { lines, found: found.length };
}

/** Bugs closed as fixed from this moment on need a traced Cause: line (the day after CIV-7185 was built). */
const CAUSE_NEEDED_FROM = '2026-12-25T05:00:00Z';

/** What `npm run flags` prints: the bugs closed as fixed since the rule began that never got a traced cause. */
export function causeFlagLines(bugs: readonly CauseBug[], failures: readonly string[], now = new Date()): string[] {
  const missing = bugs.filter(b => b.status === 'fixed' && b.closed && Date.parse(b.closed) >= Date.parse(CAUSE_NEEDED_FROM) && !(b.cause?.traced && isCauseGroup(b.cause.group)))
    .sort((a, b) => (b.closed ?? '').localeCompare(a.closed ?? ''));
  const why = (c: Cause | null) => !c ? 'no Cause: line' : c.traced ? `"${c.group}" is not a known group` : 'Cause: not traced';
  return [
    ...failures.map(f => `WARNING: ${f}. Bugs closed without a cause may be missing below.`),
    ...(missing.length ? [`Bugs closed as fixed without a traced Cause: line (${missing.length}):`, ...missing.map(b => `${b.id} · fixed ${day(b.closed!, now)} · ${why(b.cause)} · ${b.title}`)]
      : [failures.length ? "Couldn't check every bug for its Cause: line." : 'Bugs closed as fixed without a traced Cause: line: none.']),
  ];
}
