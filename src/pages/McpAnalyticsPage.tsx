import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout from './McpPageLayout';
import { Calls, PARAGRAPH, SECTIONS, Section, testColumns, TT, Usage } from './McpDocsPage';
import { MCP_ANALYTICS_PATH } from '../../shared/rules/paths';

/** Ryan: "Why not make a page for Users and Analytrics": questions per day, the test rounds and every call, on their own page. */
export default function McpAnalyticsPage() {
  const tally = useLiveMcpTestTally();
  useEffect(() => { document.title = tabTitle(C.contents.analytics); }, []);
  return (
    <McpPageLayout page={MCP_ANALYTICS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-rounds' || x.id === 'mcp-calls')}>
      <PageTitle>{C.contents.analytics}</PageTitle>
      <Section id="mcp-usage"><Usage /></Section>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        <div className="mt-4"><ScrollX><DataTable layout="page" columns={testColumns} rows={tally.apps} rowKey={r => r.app} caption={C.contents.tests} /></ScrollX></div>
        <p className={PARAGRAPH}>{TT.scoring}</p>
      </Section>
      <Section id="mcp-calls"><Calls /></Section>
    </McpPageLayout>
  );
}
