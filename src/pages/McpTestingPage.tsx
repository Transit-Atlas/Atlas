import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { tallyFor, type McpInclude } from '../../shared/mcpInclude';
import { tabTitle } from '../../shared/pageNames';
import { MCP_TESTING_PATH } from '../../shared/rules/paths';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import McpTestTallyTabs from './McpTestTallyTabs';
import { TestQuestions } from './mcp/McpTestQuestions';
import { PARAGRAPH, SECTIONS, Section, TT } from './mcp/mcpShared';
import { Overview } from './mcp/McpOverview';
import { useUsageDays } from './mcp/McpUsage';
import { Calls } from './mcp/McpCalls';

/**
 * CIV-5775: Internal links (automated or not). A link's group is its kind (CIV-5774's shared rule: an automated call shows
 * under its link's group), so Analytics' External and this never share a link.
 */
export const TESTING_INCLUDE = ['internal'] as const satisfies readonly McpInclude[];

/**
 * CIV-5775 (Ryan, picked 1; spec ANALYTICS_PAGES.md): our own use. Test rounds and scores, every test question (CIV-5979),
 * our chats' calls and this Mac's local server, and the versions, so local test
 * builds never sit beside External links' figures.
 */
export default function McpTestingPage() {
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  const tally = tallyFor(useLiveMcpTestTally(), TESTING_INCLUDE);
  useEffect(() => { document.title = tabTitle(C.contents.testing); }, []);
  const who = C.pages.internalWho;
  // CIV-5978: one day choice for the usage tiles and the tools chart.
  const [days, setDays] = useUsageDays();
  return (
    <McpPageLayout page={MCP_TESTING_PATH} items={SECTIONS.filter(x => x.id === 'mcp-rounds' || x.id === 'mcp-questions' || x.id === 'mcp-calls' || x.id === 'mcp-usage')} figuresReadAt={figures.readAt} onFiguresRead={figures.report}>
      <PageTitle>{C.contents.testing}</PageTitle>
      <McpFiguresUpdatedLine line={figures.line} />
      <p className={PARAGRAPH}>{C.pages.testingIntro}</p>
      {/* CIV-6893 (Ryan, of Usage: "why is the most useful thing at the very bottom too lol"): Usage first, as in SECTIONS. */}
      <Section id="mcp-usage"><Overview include={TESTING_INCLUDE} who={who} days={days} onDays={setDays} /></Section>
      <Section id="mcp-rounds">
        <p className={PARAGRAPH}>{TT.intro}</p>
        {tally && (
          <>
            <div className="mt-4"><McpTestTallyTabs tally={tally} /></div>
            <p className={PARAGRAPH}>{TT.scoring}</p>
          </>
        )}
      </Section>
      {/* CIV-5979 (Ryan picked 1): every test question here, with the rounds; the Questions page has only link questions. */}
      <Section id="mcp-questions"><TestQuestions tally={tally} /></Section>
      <Section id="mcp-calls"><Calls include={TESTING_INCLUDE} days={days} /></Section>
    </McpPageLayout>
  );
}
