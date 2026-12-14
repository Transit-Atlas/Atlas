import { useEffect, useState } from 'react';
import { PageTitle } from '../components/ui/PageTitle';
import DataTable from '../components/ui/DataTable';
import ScrollX from '../components/ui/ScrollX';
import SearchBox from '../components/ui/SearchBox';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { tallyFor } from '../../shared/mcpInclude';
import { NO_SEARCH_MATCHES } from '../../shared/noticeCopy';
import { tabTitle } from '../../shared/pageNames';
import { MCP_QUESTIONS_PATH } from '../../shared/rules/paths';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import McpPageLayout from './McpPageLayout';
import { questionColumns, questionMatches, questionTableRows } from './mcpTestColumns';
import { PARAGRAPH, useInclude } from './mcp/mcpShared';

/**
 * CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every test
 * question on its own page, in the MCP pages' shared layout and table, filtered by the shared Include menu and a search box.
 * Analytics keeps the most recently asked few and links here.
 */
export default function McpQuestionsPage() {
  const tally = useLiveMcpTestTally();
  const { include, menu } = useInclude();
  const [search, setSearch] = useState('');
  const shownTally = tallyFor(tally, include);
  useEffect(() => { document.title = tabTitle(C.contents.questions); }, []);
  const rows = shownTally ? questionTableRows(shownTally.questions).filter(r => questionMatches(r, search)) : [];
  return (
    <McpPageLayout page={MCP_QUESTIONS_PATH}>
      <PageTitle>{C.contents.questions}</PageTitle>
      <p className={PARAGRAPH}>{C.questions.intro}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {menu}
        <SearchBox value={search} onChange={setSearch} placeholder={C.questions.search} />
      </div>
      {!shownTally ? <p className={PARAGRAPH}>{C.include.noExternalTests}</p>
        : rows.length ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={rows} rowKey={r => r.id} caption={C.contents.questions} /></ScrollX></div>
        : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
    </McpPageLayout>
  );
}
