import { useState } from 'react';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import Tabs from '../components/ui/Tabs';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import type { McpTestTally } from '../../shared/mcpTestTally';
import { modelColumns, testColumns, versionColumns } from './mcpTestColumns';

const TT = C.tests;
type View = 'app' | 'model' | 'version';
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
