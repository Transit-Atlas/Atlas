import { useState } from 'react';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import Tabs from '../components/ui/Tabs';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, decimalText, percentText } from '../../shared/numberText';
import type { McpTestTally, TallyModelRow, TallyVersionRow } from '../../shared/mcpTestTally';
import { testColumns } from './McpDocsPage';

const TT = C.tests;
type View = 'app' | 'model' | 'version';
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

/** CIV-5231: one Atlas Studio version's graded answers, the version as the round recorded it. */
export const versionColumns: DataTableColumn<TallyVersionRow>[] = [
  { key: 'version', header: TT.version, rowHeader: true, className: 'font-normal', cell: r => r.version ?? notRecorded },
  { key: 'scored', header: TT.scored, cell: r => countText(r.scored) },
  { key: 'passed', header: TT.passed, cell: r => countText(r.passed) },
  { key: 'rate', header: TT.rate, cell: r => percentText(r.passed / r.scored) },
];

/** The Analytics page's test results: the by-app table, with the by-AI-model and by-version views beside it on the shared tabs. */
export default function McpTestTallyTabs({ tally }: { tally: McpTestTally }) {
  const [view, setView] = useState<View>('app');
  return (
    <>
      <Tabs label={TT.tabsLabel} value={view} onChange={setView} options={[['app', TT.tabs.app], ['model', TT.tabs.model], ['version', TT.tabs.version]] as const} />
      <div className="mt-4">
        <ScrollX>
          {view === 'app' && <DataTable layout="page" columns={testColumns} rows={tally.apps} rowKey={r => r.app} caption={C.contents.tests} />}
          {view === 'version' && <DataTable layout="page" columns={versionColumns} rows={tally.versions} rowKey={r => r.version ?? ''} caption={TT.tabs.version} />}
          {view === 'model' && <DataTable layout="page" columns={modelColumns} rows={tally.models} rowKey={r => r.model ?? ''} caption={TT.tabs.model} />}
        </ScrollX>
      </div>
    </>
  );
}
