import { useEffect, useState } from 'react';
import MenuButton from '../components/ui/MenuButton';
import { MCP_INCLUDE_DEFAULT, MCP_INCLUDES, tallyFor, type McpInclude } from '../../shared/mcpInclude';
import { joinList } from '../../shared/overflowText';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout from './McpPageLayout';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { questionColumns, questionTableRows } from './mcpTestColumns';
import McpTestTallyTabs from './McpTestTallyTabs';
import { PARAGRAPH, SECTIONS, Section, TT } from './mcp/mcpShared';
import { Usage } from './mcp/McpUsage';
import { Overview } from './mcp/McpOverview';
import { Calls } from './mcp/McpCalls';
import { MCP_ANALYTICS_PATH } from '../../shared/rules/paths';

/** Ryan: "Why not make a page for Users and Analytrics": questions per day, the test rounds and every call, on their own page. */
export default function McpAnalyticsPage() {
  const tally = useLiveMcpTestTally();
  // CIV-5502: one Include menu filters every table and chart on the page; External alone to start. At least one stays picked.
  const [include, setInclude] = useState<readonly McpInclude[]>(MCP_INCLUDE_DEFAULT);
  const toggle = (g: McpInclude) => setInclude(now => (now.includes(g) ? (now.length > 1 ? now.filter(x => x !== g) : now) : MCP_INCLUDES.filter(x => x === g || now.includes(x))));
  const shownTally = tallyFor(tally, include);
  useEffect(() => { document.title = tabTitle(C.contents.analytics); }, []);
  return (
    <McpPageLayout page={MCP_ANALYTICS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-rounds' || x.id === 'mcp-questions' || x.id === 'mcp-calls')}>
      <PageTitle>{C.contents.analytics}</PageTitle>
      <MenuButton
        multiple
        label={C.include.button(joinList(include.map(g => C.include.options[g])))}
        values={include}
        onToggle={toggle}
        options={MCP_INCLUDES.map(g => ({ key: g, label: C.include.options[g] }))}
      />
      {/* CIV-5591: the site Overview's key figures, for the MCP, at the top of Usage. */}
      <Section id="mcp-usage"><Overview include={include} /><Usage include={include} /></Section>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        {shownTally ? (
          <>
            <div className="mt-4"><McpTestTallyTabs tally={shownTally} /></div>
            <p className={PARAGRAPH}>{TT.scoring}</p>
          </>
        ) : <p className={PARAGRAPH}>{C.include.noExternalTests}</p>}
      </Section>
      <Section id="mcp-questions">
        <p className={PARAGRAPH}>{C.questions.intro}</p>
        {shownTally
          ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={questionTableRows(shownTally.questions)} rowKey={r => r.id} caption={C.contents.questions} /></ScrollX></div>
          : <p className={PARAGRAPH}>{C.include.noExternalTests}</p>}
      </Section>
      <Section id="mcp-calls"><Calls include={include} /></Section>
    </McpPageLayout>
  );
}
