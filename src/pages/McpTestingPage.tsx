import { useEffect } from 'react';
import { Link } from 'react-router';
import ArrowLink from '../components/ui/ArrowLink';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { tallyFor, type McpInclude } from '../../shared/mcpInclude';
import { tabTitle } from '../../shared/pageNames';
import { MCP_RECENT_QUESTIONS_SHOWN } from '../../shared/rules/limits';
import { MCP_QUESTIONS_PATH, MCP_TESTING_PATH } from '../../shared/rules/paths';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import McpPageLayout from './McpPageLayout';
import McpTestTallyTabs from './McpTestTallyTabs';
import { questionColumns, recentQuestionRows } from './mcpTestColumns';
import { PARAGRAPH, SECTIONS, Section, TT } from './mcp/mcpShared';
import { Overview } from './mcp/McpOverview';
import { Usage } from './mcp/McpUsage';
import { Calls } from './mcp/McpCalls';

/**
 * CIV-5775: Internal links (automated or not). A link's group is its kind (CIV-5774's shared rule: an automated call shows
 * under its link's group), so Analytics' External and this never share a link.
 */
export const TESTING_INCLUDE = ['internal'] as const satisfies readonly McpInclude[];

/**
 * CIV-5775 (Ryan, picked 1; spec ANALYTICS_PAGES.md): our own use. Test rounds and scores, the test questions (the most
 * recent here, every one on Questions), our chats' calls and this Mac's local server, and the versions, so local test
 * builds never sit beside External links' figures.
 */
export default function McpTestingPage() {
  const tally = tallyFor(useLiveMcpTestTally(), TESTING_INCLUDE);
  useEffect(() => { document.title = tabTitle(C.contents.testing); }, []);
  const who = C.pages.internalWho;
  return (
    <McpPageLayout page={MCP_TESTING_PATH} items={SECTIONS.filter(x => x.id === 'mcp-rounds' || x.id === 'mcp-questions' || x.id === 'mcp-calls' || x.id === 'mcp-usage')}>
      <PageTitle>{C.contents.testing}</PageTitle>
      <p className={PARAGRAPH}>{C.pages.testingIntro}</p>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        {tally && (
          <>
            <div className="mt-4"><McpTestTallyTabs tally={tally} /></div>
            <p className={PARAGRAPH}>{TT.scoring}</p>
          </>
        )}
      </Section>
      <Section id="mcp-questions">
        <p className={PARAGRAPH}>{C.questions.recentIntro(MCP_RECENT_QUESTIONS_SHOWN)}</p>
        {tally && <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={recentQuestionRows(tally.questions, MCP_RECENT_QUESTIONS_SHOWN)} rowKey={r => r.id} caption={C.contents.questions} /></ScrollX></div>}
        <p className="mt-3"><ArrowLink as={Link} to={MCP_QUESTIONS_PATH} tone="page">{C.pages.testQuestionsLink}</ArrowLink></p>
      </Section>
      <Section id="mcp-calls"><Calls include={TESTING_INCLUDE} /></Section>
      <Section id="mcp-usage"><Overview include={TESTING_INCLUDE} who={who} /><Usage include={TESTING_INCLUDE} who={who} /></Section>
    </McpPageLayout>
  );
}
