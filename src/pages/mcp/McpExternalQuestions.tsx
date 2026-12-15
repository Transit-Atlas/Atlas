import { MISSING_VALUE } from '../../../shared/missingValue';
import { recentDateTimeText } from '../../../shared/dateText';
import { countText } from '../../../shared/numberText';
import { listIn, MCP_TESTERS_API_URL } from '../../../shared/mcpTesters';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../../lib/cachedFetch';
import type { McpExternalQuestion, McpExternalQuestionPage } from '../../../shared/mcpLinks';
import DataTable, { figureColumn, nameColumn, type DataTableColumn } from '../../components/ui/DataTable';
import ScrollX from '../../components/ui/ScrollX';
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
 * once; `showMore` reads the next and adds it, once (a page is added only where it follows the rows already held). A page
 * that fails leaves the rows held, says so, and Show more tries it again. Analytics uses the first page only.
 */
export function useExternalQuestions() {
  const [pages, setPages] = useState<McpExternalQuestionPage[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const busy = useRef(false);
  const readFrom = useCallback(async (offset: number) => {
    if (busy.current) return;
    busy.current = true;
    setState('loading');
    try {
      const res = await fetch(`${MCP_TESTERS_API_URL}?externalQuestions=1&offset=${offset}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      const page = readPage(await res.json());
      if (!page) throw new Error('unreadable');
      setPages(now => (now.reduce((n, p) => n + p.questions.length, 0) === offset ? [...now, page] : now));
      setState('ready');
    } catch {
      setState('error');
    } finally {
      busy.current = false;
    }
  }, []);
  useEffect(() => { void readFrom(0); }, [readFrom]);
  const rows = pages.flatMap(p => p.questions);
  const held = pages.length > 0;
  return {
    state: held ? 'ready' as const : state === 'error' ? 'error' as const : 'loading' as const,
    data: held ? rows : null,
    more: held && state !== 'loading' && !!pages[pages.length - 1].more,
    reading: held && state === 'loading',
    moreFailed: held && state === 'error',
    showMore: () => { void readFrom(rows.length); },
  };
}

const columns: DataTableColumn<McpExternalQuestion>[] = [
  nameColumn({ key: 'question', header: C.questions.question, rowHeader: true, className: 'font-normal', cell: q => q.question ?? MISSING_VALUE }),
  { key: 'link', header: P.link, cell: q => q.tester },
  figureColumn({ key: 'calls', header: P.calls, cell: q => countText(q.calls) }),
  figureColumn({ key: 'asked', header: P.asked, className: 'whitespace-nowrap', cell: q => recentDateTimeText(q.at) ?? MISSING_VALUE }),
];

export function ExternalQuestionsTable({ rows }: { rows: readonly McpExternalQuestion[] }) {
  return <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={rows} rowKey={q => `${q.tester}|${q.at}|${q.question ?? ""}`} caption={C.contents.externalQuestions} /></ScrollX></div>;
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
