import { MISSING_VALUE } from '../../../shared/missingValue';
import { recentDateTimeText } from '../../../shared/dateText';
import { countText } from '../../../shared/numberText';
import { listIn, MCP_TESTERS_API_URL } from '../../../shared/mcpTesters';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FETCH_TIMEOUT_MS } from '../../lib/cachedFetch';
import type { LoadStatus } from '../../hooks/loadState.ts';
import type { McpExternalQuestion, McpExternalQuestionPage } from '../../../shared/mcpLinks';
import DataTable, { figureColumn, nameColumn, wideFigureColumn, type DataTableColumn } from '../../components/ui/DataTable';
import ScrollX from '../../components/ui/ScrollX';

const P = C.pages;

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
  const [state, setState] = useState<LoadStatus>('loading');
  // CIV-6102: when the newest page landed, for the page's "Updated …" line.
  const [readAt, setReadAt] = useState<string | null>(null);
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
      setReadAt(new Date().toISOString());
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
    readAt: held ? readAt : null,
    showMore: () => { void readFrom(rows.length); },
    /** CIV-6163: the first page again, for PageLoadState's Retry. */
    retry: () => { void readFrom(0); },
  };
}

const columns: DataTableColumn<McpExternalQuestion>[] = [
  nameColumn({ key: 'question', header: C.questions.question, rowHeader: true, className: 'font-normal', cell: q => q.question ?? MISSING_VALUE }),
  { key: 'link', header: P.link, cell: q => q.tester },
  figureColumn({ key: 'calls', header: P.calls, cell: q => countText(q.calls) }),
  wideFigureColumn({ key: 'asked', header: P.asked, cell: q => recentDateTimeText(q.at) ?? MISSING_VALUE }),
];

export function ExternalQuestionsTable({ rows }: { rows: readonly McpExternalQuestion[] }) {
  return <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={rows} rowKey={q => `${q.tester}|${q.at}|${q.question ?? ""}`} caption={C.contents.externalQuestions} /></ScrollX></div>;
}
