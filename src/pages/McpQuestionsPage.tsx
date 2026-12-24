import { useEffect, useState } from 'react';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import MenuButton from '../components/ui/MenuButton';
import SearchBox from '../components/ui/SearchBox';
import { MCP_DOCS as C } from '../../shared/mcpDocsCopy';
import {
  QUESTION_ALL_LINKS, QUESTION_DATE_DEFAULT, QUESTION_DATE_WINDOWS, inDateWindow, matchesLink, questionLinks, type QuestionDateWindow,
} from '../../shared/mcpQuestionFilters';
import { NO_SEARCH_MATCHES, SHOW_MORE_RESULTS_LABEL } from '../../shared/noticeCopy';
import { searchFinds } from '../../shared/searchFold';
import { tabTitle } from '../../shared/pageNames';
import { MCP_QUESTIONS_PATH } from '../../shared/rules/paths';
import { useLiveMcpTestTally } from '../hooks/useLiveMcpTestTally';
import McpPageLayout, { McpFiguresUpdatedLine, useMcpFiguresReadAt } from './McpPageLayout';
import { ExternalQuestionsTable, useExternalQuestions } from './mcp/McpExternalQuestions';
import { TestQuestions } from './mcp/McpTestQuestions';
import { ACTION_PILL, PARAGRAPH } from './mcp/mcpShared';
import Pill from '../components/ui/Pill';
import PageLoadState from '../components/ui/PageLoadState';

const F = C.questions.filters;

/**
 * CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every asked
 * question on its own page, in the MCP pages' shared layout and table. Filters (brief: "link, app, date, pass/fail where
 * known"): date, link and search; no list records the app per question.
 * CIV-6891: what people asked through links, then our test questions and how they did, each list with its own filters.
 */
export default function McpQuestionsPage() {
  const external = useExternalQuestions();
  const tally = useLiveMcpTestTally();
  // CIV-6102: when the figures were read, in the side menu (under the title on narrow screens).
  const figures = useMcpFiguresReadAt();
  const { report } = figures;
  useEffect(() => { if (external.readAt) report(external.readAt); }, [external.readAt, report]);
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<QuestionDateWindow>(QUESTION_DATE_DEFAULT);
  const [link, setLink] = useState(QUESTION_ALL_LINKS);
  useEffect(() => { document.title = tabTitle(C.contents.questions); }, []);

  const externalAll = external.data ?? [];
  const externalRows = externalAll.filter(r => matchesLink(r, link) && inDateWindow(r.at, date) && searchFinds(search, [r.question]));
  const links = questionLinks(externalAll);

  return (
    <McpPageLayout page={MCP_QUESTIONS_PATH} figuresReadAt={figures.readAt}>
      <PageTitle>{C.contents.questions}</PageTitle>
      <McpFiguresUpdatedLine line={figures.line} />
      <section className="mt-10" aria-labelledby="mcp-questions-external">
        <SectionTitle id="mcp-questions-external">{C.questions.externalHeading}</SectionTitle>
        <p className={PARAGRAPH}>{C.pages.externalQuestionsIntro}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <MenuButton label={F.date[date]} value={date} onChange={setDate} options={QUESTION_DATE_WINDOWS.map(w => ({ key: w.key, label: F.date[w.key] }))} />
          {links.length > 1 && (
            <MenuButton
              label={link === QUESTION_ALL_LINKS ? F.allLinks : F.link(link)}
              value={link}
              onChange={setLink}
              options={[{ key: QUESTION_ALL_LINKS, label: F.allLinks }, ...links.map(l => ({ key: l, label: l }))]}
            />
          )}
          <SearchBox value={search} onChange={setSearch} placeholder={C.questions.search} />
        </div>
        {external.state !== 'ready' || !external.data ? <PageLoadState state={external.state === 'loading' ? 'loading' : 'error'} what="questions" loading={C.testers.loading} failed={C.testers.unavailable} onRetry={external.retry} />
          : !externalAll.length ? <p className={PARAGRAPH}>{C.pages.externalQuestionsNone}</p>
          : externalRows.length ? <ExternalQuestionsTable rows={externalRows} />
          : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
        {/* CIV-5772: every question, a page at a time ("listing every asked question"). */}
        {external.more && <p className="mt-3"><Pill {...ACTION_PILL} onClick={external.showMore}>{SHOW_MORE_RESULTS_LABEL}</Pill></p>}
        {external.reading && <p className={PARAGRAPH}>{C.testers.loading}</p>}
        {external.moreFailed && <p className={PARAGRAPH}>{C.testers.unavailable}</p>}
      </section>
      <section className="mt-12" aria-labelledby="mcp-questions-tests">
        <SectionTitle id="mcp-questions-tests">{C.questions.testsHeading}</SectionTitle>
        <TestQuestions tally={tally} />
      </section>
    </McpPageLayout>
  );
}
