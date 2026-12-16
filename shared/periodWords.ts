import { PERIOD_KEYS, PERIOD_LABELS, type PeriodKey } from './rules/periods.js';

/**
 * A time of day's bare name inside a sentence ("Saturday midday", "Weekday AM peak"): its label with every word but AM/PM
 * lower-cased, built from PERIOD_LABELS so it can't drift (CIV-3947).
 */
export const PERIOD_WORD: Record<PeriodKey, string> = Object.fromEntries(PERIOD_KEYS.map(k => [k,
  PERIOD_LABELS[k].split(' ').map(word => (/^[AP]M$/.test(word) ? word : word.toLowerCase())).join(' '),
])) as Record<PeriodKey, string>;

/**
 * A time of day inside a sentence ("1,790 buses at midday", "too few trips in the AM peak"): the one list, so a count can
 * read number first with its time of day after it (CIV-3185, Ryan's pick A1: number first in the wording).
 */
// CIV-5848: the preposition phrases whose wording is not "in the <label>" stay tabled; every other period derives its
// phrase from PERIOD_WORD so the label inside can never drift from the list.
const IN_SENTENCE_EXACT: Partial<Record<PeriodKey, string>> = { midday: 'at midday', late: 'late at night', overnight: 'overnight' };
export const PERIOD_IN_SENTENCE: Record<PeriodKey | 'all', string> = {
  all: 'across the day',
  ...Object.fromEntries(PERIOD_KEYS.map(k => [k, IN_SENTENCE_EXACT[k] ?? `in the ${PERIOD_WORD[k]}`])),
} as Record<PeriodKey | 'all', string>;
