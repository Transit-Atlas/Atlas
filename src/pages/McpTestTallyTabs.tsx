import { useState } from 'react';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import Tabs from '../components/ui/Tabs';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, decimalText, percentText } from '../../shared/numberText';
import type { McpTestTally, TallyModelRow } from '../../shared/mcpTestTally';
import { testColumns } from './McpDocsPage';

const TT = C.tests;
type View = 'app' | 'model';
const na = (scored: number, value: string) => (scored ? value : <span className="text-[var(--text-muted)]">{TT.notScored}</span>);
const notRecorded = <span className="text-[var(--text-muted)]">{TT.notRecorded}</span>;

/** CIV-5230: one AI model's rounds. The model reads as the round recorded it; none recorded shows "Not recorded". */
export const modelColumns: DataTableColumn<TallyModelRow>[] = [
  { key: 'model', header: TT.model, rowHeader: true, className: 'font-normal', cell: r => r.model ?? notRecorded },
  { key: 'questions', header: TT.questions, cell: r => countText(r.questions) },
  { key: 'scored', header: TT.scored, cell: r => na(r.scored, countText(r.scored)) },
  { key: 'rate', header: TT.rate, cell: r => na(r.scored, percentText(r.passed / r.scored)) },
  { key: 'cost', header: TT.cost, cell: r => (r.costUsd === null ? MISSING_VALUE : `$${decimalText(r.costUsd, 2)}`) },
];

/** The Analytics page's test results: the by-app table, with the by-AI-model view beside it on the shared tabs. */
export default function McpTestTallyTabs({ tally }: { tally: McpTestTally }) {
  const [view, setView] = useState<View>('app');
  return (
    <>
      <Tabs label={TT.tabsLabel} value={view} onChange={setView} options={[['app', TT.tabs.app], ['model', TT.tabs.model]] as const} />
      <div className="mt-4">
        <ScrollX>
          {view === 'app' && <DataTable layout="page" columns={testColumns} rows={tally.apps} rowKey={r => r.app} caption={C.contents.tests} />}
          {view === 'model' && <DataTable layout="page" columns={modelColumns} rows={tally.models} rowKey={r => r.model ?? ''} caption={TT.tabs.model} />}
        </ScrollX>
      </div>
    </>
  );
}
