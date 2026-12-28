/**
 * CIV-7734: starting a new full review wiped the outcomes already on the old one (CIV-7670 lost 11). They are kept beside the new
 * record (CIV-123.earlier.json) and listed by --status next to the differences that lack one. Nothing here ever fills an outcome in.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AskRecord, Difference, Outcome } from './askCheck';
import { recordsDir } from './askCheckGit';
import type { ShortRecord } from './askCheckShort';

interface Earlier { what: string; outcome: Outcome; /** The commit that review was of. */ commit: string }
export const earlierFile = (item: string): string => join(recordsDir(), `${item}.earlier.json`);
const readEarlier = (item: string): Earlier[] => existsSync(earlierFile(item)) ? JSON.parse(readFileSync(earlierFile(item), 'utf8')) as Earlier[] : [];

/** Saves the outcomes of a review about to be started over, with any saved before. The newest stands where the same words had two. Returns how many it added. */
export function keepOutcomes(item: string, old: AskRecord, short: ShortRecord | null): number {
  const of = (r: { commit: string; differences: Difference[] }) => r.differences.flatMap(d => d.outcome ? [{ what: d.what, outcome: d.outcome, commit: r.commit }] : []);
  const now = [...of(old), ...(short?.first.at === old.at ? of(short) : [])];
  if (!now.length) return 0;
  const kept = [...now, ...readEarlier(item).filter(e => !now.some(n => n.what === e.what))];
  writeFileSync(earlierFile(item), `${JSON.stringify(kept, null, 2)}\n`);
  return now.length;
}

/** What --status adds while a difference has no outcome: every earlier one, those in the very same words first. Empty when there is nothing to match. */
export function earlierOutcomes(item: string, differences: readonly Difference[]): string {
  const open = differences.filter(d => !d.outcome).map(d => d.what);
  const earlier = open.length ? readEarlier(item) : [];
  if (!earlier.length) return '';
  const same = (e: Earlier) => open.includes(e.what);
  const line = (e: Earlier) => `- ${same(e) ? '(same words) ' : ''}${e.what}\n  ${JSON.stringify(e.outcome)}, on the review of ${e.commit.slice(0, 7)}`;
  return `\nOutcomes from earlier reviews, to copy only where the difference is the same one (${earlierFile(item)}):\n${[...earlier.filter(same), ...earlier.filter(e => !same(e))].map(line).join('\n')}`;
}
