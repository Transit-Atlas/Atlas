import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_INCLUDE_DEFAULT } from '../../shared/mcpInclude';
import { tabTitle } from '../../shared/pageNames';
import { MCP_ANALYTICS_PATH } from '../../shared/rules/paths';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import { PARAGRAPH, SECTIONS, Section } from './mcp/mcpShared';
import { Overview, OVERVIEW_ORDER_ANALYTICS } from './mcp/McpOverview';
import { Usage, useUsageDays } from './mcp/McpUsage';
import { Calls } from './mcp/McpCalls';

/** CIV-5775: the one group Analytics shows: External links (MCP_INCLUDE_DEFAULT, CIV-5502). */
export const ANALYTICS_INCLUDE = MCP_INCLUDE_DEFAULT;

/**
 * CIV-5775 (Ryan, picked 1: "I think we can try 1 but keep the old version for now too"; spec ANALYTICS_PAGES.md): people
 * on External links only. How many asked questions and whether they came back, from the hosted server
 * alone. Our chats, test rounds and this Mac's local server are on Testing; the earlier combined page is kept.
 * CIV-5977 (Ryan: "feel like we should get rid of the asked section then in the analuytics page ngl"): no Asked section; what
 * people asked is on the Questions page.
 */
export default function McpAnalyticsPage() {
  useEffect(() => { document.title = tabTitle(C.contents.analytics); }, []);
  const who = C.pages.externalWho;
  // CIV-5978: one day choice for the usage tiles and the tools chart.
  const [days, setDays] = useUsageDays();
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  return (
    <McpPageLayout page={MCP_ANALYTICS_PATH} items={SECTIONS.filter(x => x.id === 'mcp-usage' || x.id === 'mcp-calls')} figuresReadAt={figures.readAt}>
      <PageTitle>{C.contents.analytics}</PageTitle>
      <McpFiguresUpdatedLine line={figures.line} />
      <p className={PARAGRAPH}>{C.pages.analyticsIntro}</p>
      <Section id="mcp-usage"><Overview include={ANALYTICS_INCLUDE} who={who} order={OVERVIEW_ORDER_ANALYTICS} onReadAt={figures.report} /><Usage include={ANALYTICS_INCLUDE} who={who} days={days} onDays={setDays} onReadAt={figures.report} /></Section>
      <Section id="mcp-calls"><Calls include={ANALYTICS_INCLUDE} hostedOnly days={days} onReadAt={figures.report} /></Section>
    </McpPageLayout>
  );
}
