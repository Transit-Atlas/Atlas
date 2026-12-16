import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C, MCP_TESTERS_SECTION_ID } from '../../shared/mcpDocsCopy';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import { Testers } from './mcp/McpLinksTable';
import { MCP_USERS_PATH } from '../../shared/rules/paths';

/** Ryan: "Why not make a page for Users and Analytrics": the links by kind (Internal, External, Agency), on their own page. */
export default function McpUsersPage() {
  useEffect(() => { document.title = tabTitle(C.contents.testers); }, []);
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  return (
    <McpPageLayout page={MCP_USERS_PATH} figuresReadAt={figures.readAt} onFiguresRead={figures.report}>
      <PageTitle id={MCP_TESTERS_SECTION_ID}>{C.contents.testers}</PageTitle>
      <McpFiguresUpdatedLine line={figures.line} />
      <div className="mt-6"><Testers /></div>
    </McpPageLayout>
  );
}
