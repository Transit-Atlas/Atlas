import { useEffect } from 'react';
/**
 * CIV-5123 (Ryan picked a new Research page under /internal, taking over CIV-5122's removed "Every study" list; "ideally
 * minimal work to make them"): every study and dataset, newest first, with its status, date and a link to its write-up.
 * The rows come from the two indexes that already list them (Atlas-Internal studies/INDEX.md, Atlas-Editorial
 * research/INDEX.md), read by the dev server, so a new study appears once it is indexed. Dev server only; the words are in
 * shared/internalResearch.ts.
 */
import DocsPageLayout from '../components/ui/DocsPageLayout';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import { FIXED_FIRST_COLUMN_REM } from '../components/ui/DataTable';
import { useFetchJson } from '../hooks/useFetchJson';
import ScrollX from '../components/ui/ScrollX';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import { LINK } from './pageStyles';
import { INTERNAL_RESEARCH_COPY as C, RESEARCH_INDEX_DEV_URL, pageRows, type ResearchIndexResponse, type ResearchRow } from '../../shared/internalResearch';
import { monthYearText, shortDate } from '../../shared/dateText';
import { MISSING_VALUE } from '../../shared/missingValue';
import { tabTitle } from '../../shared/pageNames';

/** A study's date ("Dec 12, 2026" or a month), a word column like the MCP call log's When: its own width, on one line. */
const DATE_COLUMN_REM = 7;
const COLUMNS: SortableColumn<ResearchRow>[] = [
  { key: 'date', header: C.columns.date, width: DATE_COLUMN_REM, className: 'whitespace-nowrap', cell: r => (r.date ? (r.date.length === 7 ? monthYearText(r.date) : shortDate(r.date)) ?? r.date : MISSING_VALUE), worst: r => (r.date ? Date.parse(r.date) : null) },
  { key: 'title', header: C.columns.title, width: FIXED_FIRST_COLUMN_REM, rowHeader: true, className: 'font-normal', align: 'left', cell: r => <a href={r.href} target="_blank" rel="noreferrer" className={LINK}>{r.title}</a> },
  { key: 'kind', header: C.columns.kind, align: 'left', cell: r => r.kind },
  { key: 'status', header: C.columns.status, align: 'left', cell: r => r.status ?? MISSING_VALUE },
  { key: 'summary', header: C.columns.summary, align: 'left', grow: true, narrowHide: true, cell: r => r.summary || MISSING_VALUE },
];

export default function InternalResearchPage() {
  const { state, data } = useFetchJson(RESEARCH_INDEX_DEV_URL, d => d as ResearchIndexResponse);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {state === 'loading' ? <p className={PAGE_LEAD}>{C.loading}</p>
        : data == null ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              {data.missing.includes('editorial') && <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">{C.missing(C.sources.editorial)}</p>}
              <ScrollX className="mt-6">
                <SortableDataTable columns={COLUMNS} rows={pageRows(data.rows)} rowKey={r => `${r.source}:${r.path}:${r.title}`} />
              </ScrollX>
            </>
          )}
    </DocsPageLayout>
  );
}
