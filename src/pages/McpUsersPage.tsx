import { useEffect } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import { MCP_DOCS as C, MCP_TESTERS_SECTION_ID } from '../../shared/mcpDocsCopy';
import { tabTitle } from '../../shared/pageNames';
import McpPageLayout from './McpPageLayout';
import { Testers } from './mcp/McpLinksTable';
import { MCP_USERS_PATH } from '../../shared/rules/paths';

/** Ryan: "Why not make a page for Users and Analytrics": the links by kind (Internal, External, Agency), on their own page. */
export default function McpUsersPage() {
  useEffect(() => { document.title = tabTitle(C.contents.testers); }, []);
  return (
    <McpPageLayout page={MCP_USERS_PATH}>
      <PageTitle id={MCP_TESTERS_SECTION_ID}>{C.contents.testers}</PageTitle>
      <div className="mt-6"><Testers /></div>
    </McpPageLayout>
  );
}
