import { searchFinds } from '../../shared/searchFold';
import type { ReactNode } from 'react';
import { figureColumn, mutedCell, nameColumn, type DataTableColumn } from '../components/ui/DataTable';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, decimalText, percentText } from '../../shared/numberText';
import { dateRange } from '../../shared/dateText';
import { TALLY_APP_LABELS, type TallyModelRow, type TallyQuestionRow, type TallyRow, type TallyVersionRow } from '../../shared/mcpTestTally';

const TT = C.tests;
type Counts = { questions: number; scored: number; passed: number; failed: number };
/** A count that only means something once a round was scored; unscored rows read "Not scored". */
const scoredCell = (r: Counts, value: string): ReactNode => (r.scored ? value : mutedCell(TT.notScored));
const notRecorded = mutedCell(TT.notRecorded);

/**
 * CIV-5499 (Ryan: "do we need to unify the columns at all or no", picked 1): the core columns every test-results tab
 * shows, in this one order (Questions, Scored, Passed, Failed, Pass rate); each tab's own columns come after them. The pass
 * rate reads against Scored, not Questions (CIV-4221). Guard: mcpTestColumns-5499.test.tsx.
 */
export function coreTestColumns<T extends Counts>(): DataTableColumn<T>[] {
  return ([
    { key: 'questions', header: TT.questions, cell: r => countText(r.questions) },
    { key: 'scored', header: TT.scored, cell: r => scoredCell(r, countText(r.scored)) },
    { key: 'passed', header: TT.passed, cell: r => scoredCell(r, countText(r.passed)) },
    { key: 'failed', header: TT.failed, cell: r => scoredCell(r, countText(r.failed)) },
    { key: 'rate', header: TT.rate, cell: r => scoredCell(r, percentText(r.passed / r.scored)) },
  ] as DataTableColumn<T>[]).map(figureColumn);
}
export const CORE_TEST_COLUMN_KEYS = coreTestColumns().map(c => c.key);

/** CIV-4221: per AI app; its rounds and last round come after the core columns. */
export const testColumns: DataTableColumn<TallyRow>[] = [
  nameColumn({ key: 'app', header: TT.app, rowHeader: true, className: 'font-normal', cell: r => TALLY_APP_LABELS[r.app] }),
  ...coreTestColumns<TallyRow>(),
  figureColumn({ key: 'rounds', header: TT.rounds, cell: r => countText(r.rounds) }),
  figureColumn({ key: 'last', header: TT.lastRound, cell: r => dateRange(r.lastRound, r.lastRound) }),
];

/** CIV-5230: per AI model as the round recorded it ("Not recorded" when none did); the cost logged comes last. */
export const modelColumns: DataTableColumn<TallyModelRow>[] = [
  nameColumn({ key: 'model', header: TT.model, rowHeader: true, className: 'font-normal', cell: r => r.model ?? notRecorded }),
  ...coreTestColumns<TallyModelRow>(),
  figureColumn({ key: 'cost', header: TT.cost, cell: r => (r.costUsd === null ? MISSING_VALUE : `$${decimalText(r.costUsd, 2)}`) }),
];

/** CIV-5231: per Atlas Studio version as the round recorded it. */
export const versionColumns: DataTableColumn<TallyVersionRow>[] = [
  nameColumn({ key: 'version', header: TT.version, rowHeader: true, className: 'font-normal', cell: r => r.version ?? notRecorded }),
  ...coreTestColumns<TallyVersionRow>(),
];

/**
 * CIV-5500: per bank question. Its Passed, Failed and Pass rate cells are the core ones (coreTestColumns), read from the
 * row as asked / scored; Times asked takes the place of Questions, and Scored is not shown. Cost and calls show the shared
 * missing value where no round saved them.
 */
export type QuestionTableRow = TallyQuestionRow & Counts;
/** Most failed first (the tally's own order), with the core columns' counts added. */
export const questionTableRows = (rows: readonly TallyQuestionRow[]): QuestionTableRow[] =>
  rows.map(r => ({ ...r, questions: r.asked, scored: r.passed + r.failed }))
    .sort((a, b) => b.failed - a.failed || b.asked - a.asked || a.id.localeCompare(b.id, undefined, { numeric: true }));
/** CIV-5772: the Questions page's search: a question's ID, its words or its area hold the text. */
export const questionMatches = (r: TallyQuestionRow, text: string) => searchFinds(text, [r.id, r.text, r.area]);
const QC = C.questions;
const core = (key: string) => coreTestColumns<QuestionTableRow>().find(c => c.key === key)!;
export const questionColumns: DataTableColumn<QuestionTableRow>[] = [
  nameColumn({ key: 'question', header: QC.question, rowHeader: true, className: 'font-normal', cell: r => <>{r.text}<span className="block text-xs text-[var(--text-muted)]">{r.area}</span></> }),
  { ...core('questions'), header: QC.asked },
  core('passed'),
  core('failed'),
  core('rate'),
  figureColumn({ key: 'calls', header: QC.calls, cell: r => (r.avgCalls === null ? MISSING_VALUE : decimalText(r.avgCalls, 1)) }),
  figureColumn({ key: 'cost', header: QC.cost, cell: r => (r.avgCostUsd === null ? MISSING_VALUE : `$${decimalText(r.avgCostUsd, 2)}`) }),
  figureColumn({ key: 'last', header: QC.lastAsked, cell: r => dateRange(r.lastAsked, r.lastAsked) }),
];
/** CIV-6921: whether any test question has a saved cost; until one does, the table has no cost column and its intro names none. */
export const questionsHaveCost = (rows: readonly TallyQuestionRow[]) => rows.some(r => r.avgCostUsd !== null);
/** The columns for a tally: every one, less the cost while no question has one, which leaves its width to Question. */
export const questionColumnsFor = (rows: readonly TallyQuestionRow[]) => (questionsHaveCost(rows) ? questionColumns : questionColumns.filter(c => c.key !== 'cost'));
