/**
 * CIV-5772 (brief: "listing every asked question with its filters (link, app, date, pass/fail where known)"): the Questions
 * page's filters, in one place. Date windows apply to both lists; Link only to External questions (the only ones logged with
 * a link); Result only to test questions (the only ones scored). Neither list records the app per question, so there is no
 * App filter. Not asked for: the windows' lengths.
 */
import type { TallyQuestionRow } from './mcpTestTally';
import type { McpExternalQuestion } from './mcpLinks';

const DAY_MS = 24 * 60 * 60 * 1000;

export const QUESTION_DATE_WINDOWS = [
  { key: 'all', days: null },
  { key: 'week', days: 7 },
  { key: 'month', days: 30 },
] as const satisfies readonly { key: string; days: number | null }[];
export type QuestionDateWindow = (typeof QUESTION_DATE_WINDOWS)[number]['key'];
export const QUESTION_DATE_DEFAULT: QuestionDateWindow = 'all';

export const QUESTION_RESULTS = ['all', 'failed', 'passed'] as const;
export type QuestionResult = (typeof QUESTION_RESULTS)[number];
export const QUESTION_RESULT_DEFAULT: QuestionResult = 'all';

/** The Link filter's "every link" key (no hosted link is named this: names are people's or agencies' names). */
export const QUESTION_ALL_LINKS = '';

/** Whether a date (an ISO time or a YYYY-MM-DD day) falls in the window, counted back from `now`. */
export function inDateWindow(date: string, window: QuestionDateWindow, now = Date.now()): boolean {
  const days = QUESTION_DATE_WINDOWS.find(w => w.key === window)?.days ?? null;
  if (days === null) return true;
  const at = Date.parse(date);
  return Number.isFinite(at) && at >= now - days * DAY_MS;
}

/** A test question's result: Failed holds every question that failed at least once; Passed, those scored and never failed. */
export function matchesResult(r: Pick<TallyQuestionRow, 'passed' | 'failed'>, result: QuestionResult): boolean {
  if (result === 'failed') return r.failed > 0;
  if (result === 'passed') return r.passed > 0 && r.failed === 0;
  return true;
}

/** The External questions' links, A to Z, for the Link menu. */
export const questionLinks = (rows: readonly McpExternalQuestion[]): string[] =>
  [...new Set(rows.map(r => r.tester))].sort((a, b) => a.localeCompare(b));

export const matchesLink = (r: McpExternalQuestion, link: string) => link === QUESTION_ALL_LINKS || r.tester === link;
