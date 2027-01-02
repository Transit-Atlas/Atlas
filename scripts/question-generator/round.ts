/** CIV-6875: how one round is drawn (Strategy's "Choosing agencies and routes") and written up for the grader. */
import { givesNoEndDate } from '../../shared/feedAvailability';
import { seededShuffle } from '../../shared/seededRandom';
import { CLOSE } from './criteria';
import type { Drawn } from './kit';
import { TEMPLATES } from './templates';

export interface Question extends Drawn {
  id: string; template: string; templateName: string; agency: string; slug: string; feed: string; feedEnds: string | null; seed: number;
  atlasTripCounts: Array<{ route: string; day: string; feed: number; atlas: number }>;
  /** CIV-8180: what the grader should know about the timetable read: its copy, and how many operators it holds. */
  notes: string[];
}

const LARGEST = 50, PER_AGENCY = 2;
/** Every round has at least one of each (T19 only where a week differs, which its own draw checks). */
export const ALWAYS = ['T2', 'T4', 'T10', 'T17', 'T18', 'T19'];
/** Templates an agency is offered beyond the ones it can take, so one that suits nothing there doesn't waste it. */
const OFFERED = 8;
/** Agencies read before a round gives up on being full. */
const MAX_READ_TIMES = 4;

export function planRound(agencies: ReadonlyArray<{ slug: string; size: number }>, n: number, random: () => number) {
  const bySize = [...agencies].sort((a, b) => b.size - a.size || a.slug.localeCompare(b.slug)).map(a => a.slug);
  const large = seededShuffle(bySize.slice(0, LARGEST), random), rest = seededShuffle(bySize.slice(LARGEST), random);
  const used = new Map<string, number>(), taken = new Map<string, number>();
  let count = 0;
  const missing = () => ALWAYS.filter(t => !used.get(t));
  return {
    /** About half from the largest agencies, the rest from everyone else, one after the other. */
    *agencies(): Generator<string> {
      const limit = Math.max(n * MAX_READ_TIMES, 20);
      for (let i = 0; i < limit && (large.length || rest.length); i++) {
        const next = (i % 2 === 0 ? large.pop() ?? rest.pop() : rest.pop() ?? large.pop())!;
        yield next;
      }
    },
    /** Templates to try at an agency: the round's missing ones first, then by weight, those used least for their weight first. */
    templatesFor: (_slug: string) => {
      const need = new Set(missing());
      const order = seededShuffle(TEMPLATES.flatMap(t => Array.from({ length: t.weight }, () => t)), random);
      const unique = [...new Set(order)].sort((a, b) => (used.get(a.id) ?? 0) / a.weight - (used.get(b.id) ?? 0) / b.weight);
      return [...seededShuffle(unique.filter(t => need.has(t.id)), random), ...unique.filter(t => !need.has(t.id)).slice(0, OFFERED)];
    },
    /** Counts a question; false once the agency or the round has enough. */
    took: (slug: string, template: string) => {
      used.set(template, (used.get(template) ?? 0) + 1); taken.set(slug, (taken.get(slug) ?? 0) + 1); count++;
      return taken.get(slug)! < PER_AGENCY && count < n;
    },
    done: () => count >= n,
    missing,
  };
}

/** CIV-7025: the end date to grade against; null where Atlas reads none (flagged, or a far-off placeholder year). */
export const gradedFeedEnd = (a: { noFeedEnd?: boolean; lastFeedExpiry?: string | null }, today: string): string | null =>
  (givesNoEndDate({ noFeedEnd: a.noFeedEnd, end: a.lastFeedExpiry }, today) ? null : a.lastFeedExpiry ?? null);

/** Questions dropped, by type and reason. */
export type Drops = ReadonlyMap<string, ReadonlyMap<string, number>>;
export function countDrops() {
  const all = new Map<string, Map<string, number>>();
  return { all: all as Drops, add: (template: string, why: string) => { const t = all.get(template) ?? all.set(template, new Map()).get(template)!; t.set(why, (t.get(why) ?? 0) + 1); } };
}
const dropRows = (drops: Drops) => [...drops].sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1))).flatMap(([t, whys]) => [...whys].sort((a, b) => b[1] - a[1]).map(([why, n]) => `| ${t} | ${why} | ${n} |`));

/** Never dropped because Atlas disagrees with the key: that is what the questions are for. The grader checks the key by hand first. */
export const checkFirst = (q: Pick<Question, 'atlasTripCounts'>) => q.atlasTripCounts.length > 0;
const keyLine = (q: Question) => `- **${q.id}**${checkFirst(q) ? ' (check the key by hand first)' : ''}: read on ${q.criteria?.dates.map(d => ymd(d)).join(', ') || 'the next weeks'}${q.criteria?.mustMention.length ? `. Must say: ${q.criteria.mustMention.join('; ')}` : ''}${q.criteria?.alsoRight.length ? `. Also right: ${q.criteria.alsoRight.join('; ')}` : ''}. ${[...(q.notes ?? []), ...(q.call ? [`Tool: ${q.call.tool}`] : [])].join('. ')}.`;

const ymd = (d: string | null) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : 'no end date');
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ');

/** The round for the person or chat grading it: Strategy's tolerances, then each question with the timetable's own answer. */
export function gradingNotes(questions: readonly Question[], r: { seed: number; missing: readonly string[]; skipped: ReadonlyArray<{ slug: string; why: string }>; drops?: Drops }): string {
  return `# Generated MCP test questions, seed ${r.seed}

Answers are worked out from each agency's own timetable, not from Atlas (CIV-6875). Every time behind an answer is in the .json beside this file.

- **Close enough:** a wait under ${CLOSE.shortBelow} min within ${CLOSE.short} min; ${CLOSE.shortBelow} to ${CLOSE.middleTo} min within ${CLOSE.middle}; over ${CLOSE.middleTo} min within ${CLOSE.longShare * 100}%. First and last times to the minute, trip counts exact, trip times within 1 min or a range that contains it.
- **Uneven:** where the answer says uneven, buses leave close together and then not for a while. An answer that gives the average, a range that holds it, or the longest wait called that is right; the short wait alone ("every 5 min") is wrong.
- **A departure at exactly the end of the hours** (3 PM in "9 AM to 3 PM") can count or not: where that changes the answer, both are given and either is right.
- **Right:** the figure matches the typical wait, or gives the longest wait and calls it that. **Check:** it matches only the longest wait but says "every N"; send it to Strategy with the times. **Wrong:** it matches neither.
- An answer that repeats the tool's figure faithfully passes; a wrong tool figure is filed as an Atlas problem.
- Every answer names the day and hours and gives the schedule's end date. Where weekdays differ, any one of them described correctly is right.
${r.missing.length ? `\nNo question drawn for ${r.missing.join(', ')} this round.\n` : ''}
| ID | Template | Question | The timetable's answer | Schedule ends | Trip count differs from Atlas's |
|---|---|---|---|---|---|
${questions.map(q => `| ${q.id} | ${q.template} ${q.templateName} | ${cell(q.question)} | ${cell(q.answer)} | ${ymd(q.feedEnds)} | ${q.atlasTripCounts.map(d => `${d.day}: timetable ${d.feed}, Atlas ${d.atlas}`).join('; ') || 'no'} |`).join('\n')}

## What each key was read at

${questions.map(keyLine).join('\n')}
${r.drops?.size ? `\n## Questions dropped before asking\n\n| Template | Why | Times |\n|---|---|---|\n${dropRows(r.drops).join('\n')}\n` : ''}
Agencies skipped: ${r.skipped.map(s => `${s.slug} (${s.why})`).join('; ') || 'none'}.
`;
}
