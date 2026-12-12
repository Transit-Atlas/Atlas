import { useEffect, useState } from 'react';
/**
 * CIV-5123 (Ryan picked a new Research page under /internal, taking over CIV-5122's removed "Every study" list; "ideally
 * minimal work to make them"): every study and dataset, newest first, with its status, date and a link to its write-up.
 * The rows come from the two indexes that already list them (Atlas-Internal studies/INDEX.md, Atlas-Editorial
 * research/INDEX.md), read by the dev server, so a new study appears once it is indexed. Dev server only; the words are in
 * shared/internalResearch.ts.
 */
import DocsPageLayout from '../components/ui/DocsPageLayout';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import ScrollX from '../components/ui/ScrollX';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import { LINK } from './pageStyles';
import { INTERNAL_RESEARCH_COPY as C, RESEARCH_INDEX_DEV_URL, newestFirst, type ResearchIndexResponse, type ResearchRow } from '../../shared/internalResearch';
import { monthYearText, shortDate } from '../../shared/dateText';
import { MISSING_VALUE } from '../../shared/missingValue';
import { tabTitle } from '../../shared/pageNames';

const COLUMNS: SortableColumn<ResearchRow>[] = [
  { key: 'date', header: C.columns.date, width: 7, className: 'whitespace-nowrap', cell: r => (r.date ? (r.date.length === 7 ? monthYearText(r.date) : shortDate(r.date)) ?? r.date : MISSING_VALUE), worst: r => (r.date ? Date.parse(r.date) : null) },
  { key: 'title', header: C.columns.title, width: 16, rowHeader: true, className: 'font-normal', align: 'left', cell: r => <a href={r.href} target="_blank" rel="noreferrer" className={LINK}>{r.title}</a> },
  { key: 'kind', header: C.columns.kind, align: 'left', cell: r => r.kind },
  { key: 'status', header: C.columns.status, align: 'left', cell: r => r.status ?? MISSING_VALUE },
  { key: 'summary', header: C.columns.summary, align: 'left', grow: true, narrowHide: true, cell: r => r.summary || MISSING_VALUE },
  { key: 'source', header: C.columns.source, align: 'left', narrowHide: true, className: 'whitespace-nowrap', cell: r => C.sources[r.source] },
];

export default function InternalResearchPage() {
  const [data, setData] = useState<ResearchIndexResponse | null | 'failed'>(null);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  useEffect(() => {
    fetch(RESEARCH_INDEX_DEV_URL).then(r => r.json() as Promise<ResearchIndexResponse>).then(setData).catch(() => setData('failed'));
  }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {data == null ? <p className={PAGE_LEAD}>{C.loading}</p>
        : data === 'failed' ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              {data.missing.length > 0 && <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">{C.missing(data.missing.map(s => C.sources[s]).join(' and '))}</p>}
              <ScrollX className="mt-6">
                <SortableDataTable columns={COLUMNS} rows={newestFirst(data.rows)} rowKey={r => `${r.source}:${r.path}:${r.title}`} />
              </ScrollX>
            </>
          )}
    </DocsPageLayout>
  );
}
