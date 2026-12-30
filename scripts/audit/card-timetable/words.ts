/**
 * CIV-7187, EXPECTED SIDE (no app code here): what a route card line's words claim, read back from the words themselves. A line whose words this can't read
 * is counted "not checked", never right. No card code is imported: the words are all it gets.
 */
export interface TimeSpan { from: number; to: number }
export type Claim =
  | { kind: 'every'; low: number; high: number; from?: number; until?: TimeSpan; thenEvery?: number; beforeEvery?: number; gap?: number; early?: number[]; first?: { count: number | null; spans: TimeSpan[] } }
  | { kind: 'trips'; count: number | null; spans: TimeSpan[] }
  | { kind: 'irregular' }
  | { kind: 'noTrips' }
  | { kind: 'noFigure' };

const HALF_DAY = 720;
const clockMinutes = (h: number, m: number, suffix: string) => (h % 12) * 60 + m + (suffix === 'PM' ? HALF_DAY : 0);

const CLOCK = String.raw`(\d{1,2})(?::(\d{2}))?(?: ([AP]M))?`;
/** "7:48 PM", "1:25–1:37 AM", "11 PM–2 AM" as minutes; a start with no AM/PM takes the end's. */
export function clockSpan(text: string): TimeSpan | null {
  const m = new RegExp(`^${CLOCK}(?:–${CLOCK})?$`).exec(text.trim());
  if (!m) return null;
  const [, h1, m1, s1, h2, m2, s2] = m;
  if (h2 == null) return s1 ? { from: clockMinutes(+h1, +(m1 ?? 0), s1), to: clockMinutes(+h1, +(m1 ?? 0), s1) } : null;
  if (!s2) return null;
  return { from: clockMinutes(+h1, +(m1 ?? 0), s1 ?? s2), to: clockMinutes(+h2, +(m2 ?? 0), s2) };
}

const list = (text: string) => text.split(/, | and /);
const NUMBER = String.raw`\d+(?:\.\d+)?`;

export function readWords(words: string): Claim | null {
  let text = words.replace(/\u2060/g, '').replace(/\u00a0/g, ' ').trim().replace(/ on part of the route$/, '')
    // A clock time Atlas worked out ("until about 7:10 AM", CIV-6221) is judged as the time it names.
    .replace(/\babout (?=\d{1,2}(:\d{2})?(–\d| ?[AP]M))/g, '');
  if (/^(irregular|limited|runs irregularly( overnight)?)$/i.test(text)) return { kind: 'irregular' };
  if (/^no data for this period$/i.test(text)) return { kind: 'noFigure' };
  if (/^no trips$/i.test(text)) return { kind: 'noTrips' };
  // "This route runs only from 7–9 AM." is a route card's line where it has no rows.
  const trips = /^(?:(\d+) trips? from|Runs only from|This route runs only from) (.+?)(?:, then (every .+))?$/.exec(text.replace(/\.$/, ''));
  let first: { count: number | null; spans: TimeSpan[] } | undefined;
  if (trips && !trips[3]) {
    const spans = list(trips[2]).map(clockSpan);
    return spans.every(s => s) ? { kind: 'trips', count: trips[1] ? +trips[1] : null, spans: spans as TimeSpan[] } : null;
  }
  let early: number[] | undefined;
  const lead = /^At (.+?), then (every .+)$/.exec(text);
  if (lead) {
    const times = list(lead[1]).map(clockSpan);
    if (!times.every(t => t)) return null;
    early = times.map(t => t!.from);
    text = lead[2];
  } else if (trips?.[3]) {
    // "5 trips from 9:04 AM–12:24 PM, then every 20 min from 12:57 PM": the counted trips and the steady part are both claims.
    const spans = list(trips[2]).map(clockSpan);
    if (!spans.every(s => s)) return null;
    first = { count: trips[1] ? +trips[1] : null, spans: spans as TimeSpan[] };
    text = trips[3];
  }
  const claim: Extract<Claim, { kind: 'every' }> = { kind: 'every', low: 0, high: 0, ...(early ? { early } : {}), ...(first ? { first } : {}) };
  const gap = new RegExp(`, with (?:one (${NUMBER}) min gap|two (${NUMBER}) min gaps|gaps of ${NUMBER} and (${NUMBER}) min)`).exec(text);
  if (gap) {
    claim.gap = +(gap[1] ?? gap[2] ?? gap[3]);
    text = text.replace(gap[0], '');
  }
  const slower = new RegExp(`^every (${NUMBER}) min, then every (${NUMBER})(?: min)? from (.+)$`).exec(text);
  if (slower) {
    const from = clockSpan(slower[3]);
    return from ? { ...claim, beforeEvery: +slower[1], low: +slower[2], high: +slower[2], from: from.from } : null;
  }
  const m = new RegExp(`^(?:about )?every (${NUMBER})(?:–(${NUMBER}))? min(?: from (.+?))?(?: until (.+?))?(?:, then every (${NUMBER}) min)?$`).exec(text);
  if (!m) return null;
  claim.low = +m[1];
  claim.high = +(m[2] ?? m[1]);
  if (m[3]) {
    const from = clockSpan(m[3]);
    if (!from) return null;
    claim.from = from.from;
  }
  if (m[4]) {
    const until = clockSpan(m[4]);
    if (!until) return null;
    claim.until = until;
  }
  if (m[5]) claim.thenEvery = +m[5];
  return claim;
}
