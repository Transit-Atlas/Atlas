/**
 * CIV-7610: at most one release a day, by the Toronto calendar, since each one sends thousands of files to Cloudflare. A release counts
 * from its first upload, so one that failed or was refused after that counts too; one refused before it doesn't.
 *
 * Two things pass anyway: the weekly refresh refresh-monday.yml starts (stopping it would lose the week; one a person starts counts), and a release that
 * takes service that doesn't run off the live map, named by its Linear item.
 */
import { localDateIn } from '../shared/onDemandAvailability.js';

const TORONTO = 'America/Toronto';

/** When a release was built, from its id (release-<milliseconds in base 36>), or null for a name that isn't one. */
export function releaseBuiltAt(id: string): Date | null {
  const m = /^release-([a-z0-9]{8,9})$/.exec(id);
  return m ? new Date(parseInt(m[1], 36)) : null;
}

export interface DayLimitInput {
  /** Every release folder in the bucket, by id. */
  releaseIds: readonly string[];
  now: Date;
  /** The weekly refresh refresh-monday.yml started, not one a person did. */
  weeklyRefresh?: boolean;
  /** The Linear item saying the live map shows service that doesn't run. */
  wrongService?: string;
}

/** Why a release may not start now, or null when it may. */
export function dayLimitReason({ releaseIds, now, weeklyRefresh, wrongService }: DayLimitInput): string | null {
  if (wrongService && !/^CIV-\d+$/.test(wrongService)) return `"${wrongService}" isn't a Linear item (CIV-123).`;
  if (weeklyRefresh || wrongService) return null;
  const today = localDateIn(TORONTO, now);
  const already = releaseIds.filter(id => { const at = releaseBuiltAt(id); return at != null && localDateIn(TORONTO, at) === today; }).sort();
  if (!already.length) return null;
  return `There is one release a day, and today's (${today}) already sent its files: ${already.join(', ')}. This can go out tomorrow. `
    + "Only when the live map shows service that doesn't run may another go today, with that Linear item as wrong_service.";
}
