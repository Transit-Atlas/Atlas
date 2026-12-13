import type { ReactNode } from 'react';
import { figureColumn, nameColumn, type DataTableColumn } from '../components/ui/DataTable';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, decimalText, percentText } from '../../shared/numberText';
import { dateRange } from '../../shared/dateText';
import type { TallyModelRow, TallyRow, TallyVersionRow } from '../../shared/mcpTestTally';

const TT = C.tests;
type Counts = { questions: number; scored: number; passed: number; failed: number };
/** A count that only means something once a round was scored; unscored rows read "Not scored". */
const scoredCell = (r: Counts, value: string): ReactNode => (r.scored ? value : <span className="text-[var(--text-muted)]">{TT.notScored}</span>);
const notRecorded = <span className="text-[var(--text-muted)]">{TT.notRecorded}</span>;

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
  nameColumn({ key: 'app', header: TT.app, rowHeader: true, className: 'font-normal', cell: r => r.app }),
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
