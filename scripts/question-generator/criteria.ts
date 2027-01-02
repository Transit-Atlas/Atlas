/** CIV-8180: what is saved with each question before it's asked: the key as data, how close is close enough, and the tool call that should answer it. */
import type { Wait } from './feed';
import type { Reading } from './keyCheck';

export interface ToolCall { tool: string; args: Record<string, unknown> }
export interface Figure { what: string; value: number | string; /** The range that counts as right; one value where it must be exact. */ from: number | string; to: number | string }
export interface Criteria {
  /** The dates read, and the one week asked about where the timetable changes soon. */
  dates: string[];
  week: string | null;
  figures: Figure[];
  /** Other readings that are also right. */
  alsoRight: string[];
  mustMention: string[];
  wrongIf: string[];
}

/** Strategy's tolerances (CIV-6875), the same ones the grader's notes give. */
export const CLOSE = { shortBelow: 15, short: 1, middleTo: 30, middle: 2, longShare: 0.1 } as const;
export const closeTo = (wait: number): [number, number] => {
  const by = wait < CLOSE.shortBelow ? CLOSE.short : wait <= CLOSE.middleTo ? CLOSE.middle : CLOSE.longShare * wait;
  return [Math.round((wait - by) * 10) / 10, Math.round((wait + by) * 10) / 10];
};

const isWait = (x: object): x is Wait => 'typical' in x && 'trips' in x && 'longest' in x;
const LABELS = ['toward', 'to', 'route', 'hour', 'day'] as const;
/** Every figure in a template's facts, named by where it sits. */
function figuresIn(facts: unknown, at: string[] = []): Figure[] {
  if (facts == null || typeof facts !== 'object') return [];
  const say = (...more: string[]) => [...at, ...more].join(', ');
  if (Array.isArray(facts)) return facts.flatMap(x => figuresIn(x, at));
  if (isWait(facts)) {
    const wait = (what: string, n: number | null): Figure[] => { if (n == null) return []; const [from, to] = closeTo(n); return [{ what: say(what), value: n, from, to }]; };
    return [...wait('usual wait', facts.typical), ...wait('longest wait', facts.longest), { what: say('trips'), value: facts.trips, from: facts.trips, to: facts.trips }];
  }
  const label = LABELS.map(k => (facts as Record<string, unknown>)[k]).find(v => typeof v === 'string') as string | undefined, here = label ? [...at, label] : at;
  return Object.entries(facts).flatMap(([k, v]) => {
    if ((LABELS as readonly string[]).includes(k)) return [];
    if (typeof v === 'number') { const minutes = k === 'typical'; return [{ what: [...here, minutes ? 'usual trip time' : k].join(', '), value: v, from: minutes ? v - 1 : v, to: minutes ? v + 1 : v }]; }
    if (k === 'at' || (typeof v === 'string' && /^\d{1,2}(:\d\d)? [AP]M/.test(v))) return [{ what: [...here, k].join(', '), value: String(v), from: String(v), to: String(v) }];
    return figuresIn(v, k === 'wait' ? here : [...here, k]);
  });
}

export function criteriaOf(versions: ReadonlyArray<{ dates: string[]; facts: unknown; week?: string }>, reads: readonly Reading[], mention: readonly string[]): Criteria {
  const waits = reads.flatMap(r => (r.wait ? [r.wait as Wait] : []));
  const alsoRight = [
    ...(waits.some(w => w.atEnd) ? ['counting the departure at exactly the end of the hours'] : []),
    ...(waits.some(w => w.across) ? ['the wait that runs past the end of the hours, said as that'] : []),
    ...(waits.some(w => new Set(w.times).size < w.trips) ? ['buses in the same minute counted once, or each'] : []),
    ...(versions.length > 1 ? ['any one weekday\'s figures, said as that day\'s'] : []),
  ];
  return {
    dates: [...new Set(versions.flatMap(v => v.dates))].sort(), week: versions.find(v => v.week)?.week ?? null, figures: versions.flatMap(v => figuresIn(v.facts)), alsoRight, mustMention: [...mention],
    wrongIf: ['it makes service look more frequent, longer-running or fuller than the timetable'],
  };
}
