/**
 * CIV-7730: must this change raise CARD_MARKS_VERSION (shared/steadyCardRows.ts)? Until the next refresh, cards read the marks the
 * live release saved. That overstates service where this change removes a steady number or makes one longer, unless the version is
 * raised. Reads the base's own files, so a difference comes from the card code and not from newly built data. A shorter or added
 * number, and any faded mark, can wait for the refresh.
 *
 * The base's files come already read as the app reads them, by the base's code. This code reads them once more on top, so a value the
 * base's code cleared stays cleared.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PERIOD_KEYS, type PeriodKey } from '../../shared/config.js';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize.js';
import { CARD_MARKS_VERSION, forgetSavedMarks } from '../../shared/steadyCardRows.js';

type Feature = { properties?: Record<string, unknown> | null };
type Steady = Partial<Record<PeriodKey, number>>;

/** An agency file for comparing two versions of the code: or each side would read the marks saved in it, and a change to the code behind them would not show. */
export function withoutSavedMarks(body: string): string {
  const file = JSON.parse(body) as { features: Feature[] };
  forgetSavedMarks(file.features);
  return JSON.stringify(file);
}

/** The version a checkout saves its marks under; null where it saves none, so nothing out there can be out of date. */
export function marksVersionOf(checkout: string): number | null {
  const file = resolve(checkout, 'shared/steadyCardRows.ts');
  if (!existsSync(file)) return null;
  const code = readFileSync(file, 'utf8');
  if (!code.includes('CARD_MARKS_VERSION')) return null;
  const found = /export const CARD_MARKS_VERSION = (\d+);/.exec(code);
  // Or a reworded line would read as "saves none" and pass everything.
  if (!found) throw new Error(`${file}: CARD_MARKS_VERSION is there but its number could not be read.`);
  return Number(found[1]);
}

/** The steady numbers this code removes or makes longer on one agency's base file, one line each. Changes the features it is given. */
export function overstatedMarks(slug: string, features: readonly Feature[], work: (features: Feature[]) => void = normalizeRouteFilterFeatures): string[] {
  const before = features.map(f => ({ ...(f.properties?.steadyRowHeadwayByPeriod as Steady | undefined) }));
  forgetSavedMarks(features);
  work(features as Feature[]);
  return features.flatMap((f, i) => {
    const p = f.properties, now = p?.steadyRowHeadwayByPeriod as Steady | undefined;
    return PERIOD_KEYS.flatMap(period => {
      const old = before[i][period], next = now?.[period];
      if (old == null || (next != null && next <= old)) return [];
      return [`${slug} ${p?.routeShortName || p?.routeLongName || p?.routeId} ${p?.day ?? ''} dir ${p?.directionId ?? ''} to ${p?.headsign ?? ''}, ${period}: every ${old} min -> ${next == null ? 'no number' : `every ${next} min`}`];
    });
  });
}

/** What the comparison says and whether it fails, from the lines found at every agency. */
export function marksVerdict(lines: readonly string[], base: number | null, change: number = CARD_MARKS_VERSION): { note: string; fails: boolean } {
  if (base == null) return { note: 'Saved card numbers: the base saves none, so none can be out of date.', fails: false };
  if (!lines.length) return { note: 'Saved card numbers: none removed or made longer by this change\'s card code.', fails: false };
  const list = lines.map(l => `  - ${l}`).join('\n');
  if (change > base) return { note: `Saved card numbers: ${lines.length} removed or made longer, and CARD_MARKS_VERSION was raised (${base} to ${change}), so cards work them out again.\n${list}`, fails: false };
  return { note: `**Failed:** saved card numbers: ${lines.length} removed or made longer by this change's card code. Cards would show the old numbers until the next refresh. Raise CARD_MARKS_VERSION in shared/steadyCardRows.ts.\n${list}`, fails: true };
}
