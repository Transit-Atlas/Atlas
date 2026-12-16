import { useEffect } from 'react';
import { Link } from 'react-router';
import ArrowLink from '../components/ui/ArrowLink';
import { tallyFor } from '../../shared/mcpInclude';
import { MCP_RECENT_QUESTIONS_SHOWN } from '../../shared/rules/limits';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { questionColumns, recentQuestionRows } from './mcpTestColumns';
import McpTestTallyTabs from './McpTestTallyTabs';
import { PARAGRAPH, SECTIONS, Section, TT, useInclude } from './mcp/mcpShared';
import { Usage, useUsageDays } from './mcp/McpUsage';
import { Overview } from './mcp/McpOverview';
import { Calls } from './mcp/McpCalls';
import { MCP_ANALYTICS_COMBINED_PATH, MCP_TESTING_PATH } from '../../shared/rules/paths';

/**
 * Ryan: "Why not make a page for Users and Analytrics": questions per day, the test rounds and every call, on their own page.
 * CIV-5775 (Ryan: "keep the old version for now too"): kept as it was, as "External and internal combined", beside the
 * new Analytics and Testing pages, until he says to remove it.
 */
export default function McpAnalyticsCombinedPage() {
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  const tally = useLiveMcpTestTally(figures.report);
  // CIV-5502: one Include menu filters every table and chart on the page (shared with Questions, CIV-5772).
  const { include, menu } = useInclude();
  const shownTally = tallyFor(tally, include);
  // CIV-5978: one day choice for the usage tiles and the tools chart.
  const [days, setDays] = useUsageDays();
  useEffect(() => { document.title = tabTitle(C.combinedPage); }, []);
  return (
    <McpPageLayout page={MCP_ANALYTICS_COMBINED_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-rounds' || x.id === 'mcp-questions' || x.id === 'mcp-calls')} figuresReadAt={figures.readAt}>
      <PageTitle>{C.combinedPage}</PageTitle>
      <McpFiguresUpdatedLine line={figures.line} />
      <p className={PARAGRAPH}>{C.pages.combinedNote}</p>
      {menu}
      {/* CIV-5591: the site Overview's key figures, for the MCP, at the top of Usage. */}
      <Section id="mcp-usage"><Overview include={include} onReadAt={figures.report} /><Usage include={include} days={days} onDays={setDays} onReadAt={figures.report} /></Section>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        {shownTally ? (
          <>
            <div className="mt-4"><McpTestTallyTabs tally={shownTally} /></div>
            <p className={PARAGRAPH}>{TT.scoring}</p>
          </>
        ) : <p className={PARAGRAPH}>{C.include.noExternalTests}</p>}
      </Section>
      {/* CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): the
          most recently asked few here; CIV-5979: every test question on Testing. */}
      <Section id="mcp-questions">
        <p className={PARAGRAPH}>{C.questions.recentIntro(MCP_RECENT_QUESTIONS_SHOWN)}</p>
        {shownTally
          ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={recentQuestionRows(shownTally.questions, MCP_RECENT_QUESTIONS_SHOWN)} rowKey={r => r.id} caption={C.contents.questions} /></ScrollX></div>
          : <p className={PARAGRAPH}>{C.include.noExternalTests}</p>}
        <p className="mt-3"><ArrowLink as={Link} to={`${MCP_TESTING_PATH}#mcp-questions`} tone="page">{C.pages.testQuestionsLink}</ArrowLink></p>
      </Section>
      <Section id="mcp-calls"><Calls include={include} days={days} onReadAt={figures.report} /></Section>
    </McpPageLayout>
  );
}
