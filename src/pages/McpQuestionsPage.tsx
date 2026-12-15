import { useEffect, useState } from 'react';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import DataTable from '../components/ui/DataTable';
import MenuButton from '../components/ui/MenuButton';
import ScrollX from '../components/ui/ScrollX';
import SearchBox from '../components/ui/SearchBox';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import { MCP_INCLUDES, tallyFor } from '../../shared/mcpInclude';
import {
  QUESTION_ALL_LINKS, QUESTION_DATE_DEFAULT, QUESTION_DATE_WINDOWS, QUESTION_RESULT_DEFAULT, QUESTION_RESULTS,
  inDateWindow, matchesLink, matchesResult, questionLinks, type QuestionDateWindow, type QuestionResult,
} from '../../shared/mcpQuestionFilters';
import { NO_SEARCH_MATCHES, SHOW_MORE_RESULTS_LABEL } from '../../shared/noticeCopy';
import { tabTitle } from '../../shared/pageNames';
import { MCP_QUESTIONS_PATH } from '../../shared/rules/paths';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import McpPageLayout from './McpPageLayout';
import { questionColumns, questionMatches, questionTableRows } from './mcpTestColumns';
import { ExternalQuestionsTable, useExternalQuestions } from './mcp/McpExternalQuestions';
import { ACTION_PILL, PARAGRAPH, useInclude } from './mcp/mcpShared';
import Pill from '../components/ui/Pill';

const F = C.questions.filters;

/**
 * CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every asked
 * question on its own page, in the MCP pages' shared layout and table. It opens on every group (External, Internal,
 * Automation), so it is never empty on arrival: the External questions from the hosted log, then the test questions. Filters
 * (brief: "link, app, date, pass/fail where known"): date for both, link for External (the only ones logged with a link),
 * result for tests (the only ones scored), search for both; no list records the app per question.
 */
export default function McpQuestionsPage() {
  const tally = useLiveMcpTestTally();
  const external = useExternalQuestions();
  const { include, menu } = useInclude(MCP_INCLUDES);
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<QuestionDateWindow>(QUESTION_DATE_DEFAULT);
  const [result, setResult] = useState<QuestionResult>(QUESTION_RESULT_DEFAULT);
  const [link, setLink] = useState(QUESTION_ALL_LINKS);
  useEffect(() => { document.title = tabTitle(C.contents.questions); }, []);

  const q = search.trim().toLowerCase();
  const shownTally = tallyFor(tally, include);
  const testRows = shownTally
    ? questionTableRows(shownTally.questions).filter(r => questionMatches(r, search) && matchesResult(r, result) && inDateWindow(r.lastAsked, date))
    : [];
  const externalAll = external.data ?? [];
  const externalRows = externalAll.filter(r => matchesLink(r, link) && inDateWindow(r.at, date) && (!q || (r.question ?? '').toLowerCase().includes(q)));
  const links = questionLinks(externalAll);

  return (
    <McpPageLayout page={MCP_QUESTIONS_PATH}>
      <PageTitle>{C.contents.questions}</PageTitle>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {menu}
        <MenuButton label={F.date[date]} value={date} onChange={setDate} options={QUESTION_DATE_WINDOWS.map(w => ({ key: w.key, label: F.date[w.key] }))} />
        {include.includes('external') && links.length > 1 && (
          <MenuButton
            label={link === QUESTION_ALL_LINKS ? F.allLinks : F.link(link)}
            value={link}
            onChange={setLink}
            options={[{ key: QUESTION_ALL_LINKS, label: F.allLinks }, ...links.map(l => ({ key: l, label: l }))]}
          />
        )}
        {shownTally && (
          <MenuButton label={F.result[result]} value={result} onChange={setResult} options={QUESTION_RESULTS.map(r => ({ key: r, label: F.result[r] }))} />
        )}
        <SearchBox value={search} onChange={setSearch} placeholder={C.questions.search} />
      </div>

      {include.includes('external') && (
        <section className="mt-10" aria-labelledby="mcp-questions-external">
          <SectionTitle id="mcp-questions-external">{C.questions.externalHeading}</SectionTitle>
          <p className={PARAGRAPH}>{C.pages.externalQuestionsIntro}</p>
          {external.state === 'loading' ? <p className={PARAGRAPH}>{C.testers.loading}</p>
            : !external.data ? <p className={PARAGRAPH}>{C.testers.unavailable}</p>
            : !externalAll.length ? <p className={PARAGRAPH}>{C.pages.externalQuestionsNone}</p>
            : externalRows.length ? <ExternalQuestionsTable rows={externalRows} />
            : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
          {/* CIV-5772: every question, a page at a time ("listing every asked question"). */}
          {external.more && <p className="mt-3"><Pill {...ACTION_PILL} onClick={external.showMore}>{SHOW_MORE_RESULTS_LABEL}</Pill></p>}
          {external.reading && <p className={PARAGRAPH}>{C.testers.loading}</p>}
          {external.moreFailed && <p className={PARAGRAPH}>{C.testers.unavailable}</p>}
        </section>
      )}

      {shownTally && (
        <section className="mt-10" aria-labelledby="mcp-questions-tests">
          <SectionTitle id="mcp-questions-tests">{C.questions.testsHeading}</SectionTitle>
          <p className={PARAGRAPH}>{C.questions.intro}</p>
          {testRows.length
            ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={questionColumns} rows={testRows} rowKey={r => r.id} caption={C.questions.testsHeading} /></ScrollX></div>
            : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
        </section>
      )}
    </McpPageLayout>
  );
}
