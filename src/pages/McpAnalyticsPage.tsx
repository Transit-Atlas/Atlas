import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout from './McpPageLayout';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { questionColumns, questionTableRows } from './mcpTestColumns';
import McpTestTallyTabs from './McpTestTallyTabs';
import { Calls, PARAGRAPH, SECTIONS, Section, TT, Usage } from './McpDocsPage';
import { MCP_ANALYTICS_PATH } from '../../shared/rules/paths';

/** Ryan: "Why not make a page for Users and Analytrics": questions per day, the test rounds and every call, on their own page. */
export default function McpAnalyticsPage() {
  const tally = useLiveMcpTestTally();
  useEffect(() => { document.title = tabTitle(C.contents.analytics); }, []);
  return (
    <McpPageLayout page={MCP_ANALYTICS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-rounds' || x.id === 'mcp-questions' || x.id === 'mcp-calls')}>
      <PageTitle>{C.contents.analytics}</PageTitle>
      <Section id="mcp-usage"><Usage /></Section>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        <div className="mt-4"><McpTestTallyTabs tally={tally} /></div>
        <p className={PARAGRAPH}>{TT.scoring}</p>
      </Section>
      <Section id="mcp-questions">
        <p className={PARAGRAPH}>{C.questions.intro}</p>
        <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={questionTableRows(tally.questions)} rowKey={r => r.id} caption={C.contents.questions} /></ScrollX></div>
      </Section>
      <Section id="mcp-calls"><Calls /></Section>
    </McpPageLayout>
  );
}
