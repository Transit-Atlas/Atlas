import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_INCLUDE_DEFAULT } from '../../shared/mcpInclude';
import { tabTitle } from '../../shared/pageNames';
import { MCP_ANALYTICS_PATH } from '../../shared/rules/paths';
import McpPageLayout from './McpPageLayout';
import { PARAGRAPH, SECTIONS, Section } from './mcp/mcpShared';
import { Overview, OVERVIEW_ORDER_ANALYTICS } from './mcp/McpOverview';
import { Usage } from './mcp/McpUsage';
import { ExternalQuestions } from './mcp/McpExternalQuestions';
import { Calls } from './mcp/McpCalls';

/** CIV-5775: the one group Analytics shows: External links (MCP_INCLUDE_DEFAULT, CIV-5502). */
export const ANALYTICS_INCLUDE = MCP_INCLUDE_DEFAULT;

/**
 * CIV-5775 (Ryan, picked 1: "I think we can try 1 but keep the old version for now too"; spec ANALYTICS_PAGES.md): people
 * on External links only. How many asked questions, whether they came back, and what they asked, from the hosted server
 * alone. Our chats, test rounds and this Mac's local server are on Testing; the earlier combined page is kept.
 */
export default function McpAnalyticsPage() {
  useEffect(() => { document.title = tabTitle(C.contents.analytics); }, []);
  const who = C.pages.externalWho;
  return (
    <McpPageLayout page={MCP_ANALYTICS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-external-questions' || x.id === 'mcp-calls')}>
      <PageTitle>{C.contents.analytics}</PageTitle>
      <p className={PARAGRAPH}>{C.pages.analyticsIntro}</p>
      <Section id="mcp-usage"><Overview include={ANALYTICS_INCLUDE} who={who} order={OVERVIEW_ORDER_ANALYTICS} /><Usage include={ANALYTICS_INCLUDE} who={who} /></Section>
      <Section id="mcp-external-questions"><ExternalQuestions /></Section>
      <Section id="mcp-calls"><Calls include={ANALYTICS_INCLUDE} hostedOnly /></Section>
    </McpPageLayout>
  );
}
