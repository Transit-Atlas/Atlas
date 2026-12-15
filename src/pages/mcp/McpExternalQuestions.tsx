import { MISSING_VALUE } from '../../../shared/missingValue';
import { recentDateTimeText } from '../../../shared/dateText';
import { countText } from '../../../shared/numberText';
import { listIn, MCP_TESTERS_API_URL } from '../../../shared/mcpTesters';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { useEffect, useState } from 'react';
import type { McpExternalQuestion, McpExternalQuestionPage } from '../../../shared/mcpLinks';
import DataTable, { figureColumn, nameColumn, type DataTableColumn } from '../../components/ui/DataTable';
import ScrollX from '../../components/ui/ScrollX';
import { useFetchJson } from '../../hooks/useFetchJson';
import { Link } from 'react-router';
import ArrowLink from '../../components/ui/ArrowLink';
import { MCP_RECENT_QUESTIONS_SHOWN } from '../../../shared/rules/limits';
import { MCP_QUESTIONS_PATH } from '../../../shared/rules/paths';
import { PARAGRAPH } from './mcpShared';

const P = C.pages;
const T = C.testers;

/** CIV-5772: one page of the hosted log's External questions, newest first; `more` when older ones follow. */
const readPage = (d: unknown): McpExternalQuestionPage | null => {
  const questions = listIn<McpExternalQuestion>(d, 'questions');
  return questions ? { questions, more: (d as { more?: unknown }).more === true } : null;
};

/**
 * CIV-5772 (Ryan's spec: "listing every asked question"): the External questions a page at a time. The first page reads at
 * once; `showMore` reads the next and adds it. Analytics uses the first page only.
 */
export function useExternalQuestions() {
  const [offset, setOffset] = useState(0);
  const [pages, setPages] = useState<Map<number, McpExternalQuestionPage>>(new Map());
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?externalQuestions=1&offset=${offset}`, readPage);
  useEffect(() => {
    if (load.state === 'ready') setPages(now => (now.has(offset) ? now : new Map(now).set(offset, load.data)));
  }, [load, offset]);
  const read = [...pages.entries()].sort(([a], [b]) => a - b).map(([, p]) => p);
  const rows = read.flatMap(p => p.questions);
  const last = read[read.length - 1];
  const reading = load.state === 'loading';
  const first: 'loading' | 'error' = load.state === 'error' ? 'error' : 'loading';
  return {
    state: pages.size ? 'ready' as const : first,
    data: pages.size ? rows : null,
    more: !reading && !!last?.more,
    reading,
    showMore: () => setOffset(rows.length),
  };
}

const columns: DataTableColumn<McpExternalQuestion>[] = [
  nameColumn({ key: 'question', header: C.questions.question, rowHeader: true, className: 'font-normal', cell: q => q.question ?? MISSING_VALUE }),
  { key: 'link', header: P.link, cell: q => q.tester },
  figureColumn({ key: 'calls', header: P.calls, cell: q => countText(q.calls) }),
  figureColumn({ key: 'asked', header: P.asked, className: 'whitespace-nowrap', cell: q => recentDateTimeText(q.at) ?? MISSING_VALUE }),
];

export function ExternalQuestionsTable({ rows }: { rows: readonly McpExternalQuestion[] }) {
  return <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={rows} rowKey={q => `${q.tester}|${q.at}`} caption={C.contents.externalQuestions} /></ScrollX></div>;
}

/**
 * CIV-5775 (ANALYTICS_PAGES.md: "the questions testers asked"): the latest questions people on External links asked, from
 * the hosted log (GET /admin/questions), one row each, newest first. Until the hosted server has the route (its daily
 * deploy), or while it can't be read, it says it couldn't load.
 */
export function ExternalQuestions() {
  const load = useExternalQuestions();
  if (load.state === 'loading') return <p className={PARAGRAPH}>{T.loading}</p>;
  const rows = load.data;
  if (!rows) return <p className={PARAGRAPH}>{T.unavailable}</p>;
  if (!rows.length) return <p className={PARAGRAPH}>{P.externalQuestionsNone}</p>;
  // CIV-5772 (Ryan: "the questions go on forever"): Analytics shows the latest few; every question is on the Questions page.
  return (
    <>
      <p className={PARAGRAPH}>{P.externalQuestionsRecentIntro(MCP_RECENT_QUESTIONS_SHOWN)}</p>
      <ExternalQuestionsTable rows={rows.slice(0, MCP_RECENT_QUESTIONS_SHOWN)} />
      <p className="mt-3"><ArrowLink as={Link} to={MCP_QUESTIONS_PATH} tone="page">{C.questions.seeAll}</ArrowLink></p>
    </>
  );
}
