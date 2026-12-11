import { useMemo, useState } from 'react';
import { longDate } from '../../shared/dateText';
import { RESEARCH_PAGE_COPY as RC } from '../../shared/noticeCopy/researchPages';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText } from '../../shared/numberText';
import { FREQUENT_MEANS_DRAFT } from '../../shared/researchStories';
import DocsPageLayout, { DOCS_PAGE_COLUMN, DOCS_WIDE_TABLE } from '../components/ui/DocsPageLayout';
import SearchBox from '../components/ui/SearchBox';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import ResearchHeader from '../components/research/ResearchHeader';
import ResearchMethod from '../components/research/ResearchMethod';
import Card from '../components/ui/Card';
import { STORY_CHART_PANEL, UNDERLINED_LINK } from '../pages/pageStyles';
import FREQUENT_MEANS from '../data/frequent-means.json';

/**
 * CIV-4897 page #5: each agency's own published definition of "frequent", quoted, next to Atlas's every 15 min. Dev server only
 * (src/apps/researchDrafts.ts). Only the definitions found again on the agency's own page on 2026-12-09 are listed (Atlas-Editorial
 * research/frequent-service-research-2026-09, re-checked for CIV-4897).
 */
interface FrequentMeansRow { name: string; country: string; label: string; minutes: number | null; when: string | null; quote: string; url: string }
const DATA = FREQUENT_MEANS as { checkedAt: string; firstChecked: string; quoted: number; agencies: FrequentMeansRow[] };

/** Atlas's own line for frequent service (shared/rules/frequency.ts). */
const ATLAS_FREQUENT = 15;
const withMinutes = DATA.agencies.filter(r => r.minutes != null);
const fifteen = withMinutes.filter(r => r.minutes === ATLAS_FREQUENT).length;
const faster = withMinutes.filter(r => r.minutes! < ATLAS_FREQUENT).length;
const slower = withMinutes.filter(r => r.minutes! > ATLAS_FREQUENT).length;
const noFigure = DATA.agencies.length - withMinutes.length;

const howOften = (r: FrequentMeansRow) => (r.minutes == null ? 'No figure given' : `Every ${r.minutes} min`);

const COLUMNS: SortableColumn<FrequentMeansRow>[] = [
  { key: 'name', header: RC.columns.agency, cell: r => r.name, rowHeader: true, className: 'min-w-40 font-normal', align: 'left' },
  { key: 'label', header: RC.frequentMeans.word, cell: r => r.label, align: 'left', narrowHide: true },
  { key: 'minutes', header: RC.frequentMeans.howOften, cell: howOften, worst: r => r.minutes ?? Infinity },
  { key: 'when', header: RC.frequentMeans.when, cell: r => r.when ?? MISSING_VALUE, align: 'left', narrowHide: true },
  { key: 'source', header: RC.columns.source, cell: r => <a href={r.url} className={UNDERLINED_LINK} target="_blank" rel="noreferrer" title={r.quote}>{RC.columns.sourceLink}</a>, narrowHide: true },
];

export default function FrequentMeansPage() {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DATA.agencies.filter(r => !q || r.name.toLowerCase().includes(q));
  }, [query]);
  const figures = [
    { label: `Every ${ATLAS_FREQUENT} min, as Atlas`, value: fifteen },
    { label: 'A shorter wait', value: faster },
    { label: 'A longer wait', value: slower },
  ];
  const method = (
    <ResearchMethod parts={{
      dateConducted: <>{longDate(DATA.firstChecked)}; checked again {longDate(DATA.checkedAt)}.</>,
      sample: <>Agencies in Canada, the United States and France that publish what they mean by frequent service. {countText(DATA.quoted)} had a definition on {longDate(DATA.firstChecked)}; the {countText(DATA.agencies.length)} listed here still had it on their own page on {longDate(DATA.checkedAt)}.</>,
      sources: <>Only the agency’s own pages and documents: its network map, service standards or route pages. Each row links to its page; hover it for the words we found.</>,
      whatCounted: <>The wait in each agency’s own words. Where it gives a range ("every 2 to 12 minutes"), the longest wait counts. {countText(noFigure)} name a frequent network without a figure. Atlas calls a route frequent at every {ATLAS_FREQUENT} min or better, judged the same way for every agency.</>,
      notFound: <>The rest could not be checked again: their pages were gone, blocked automated visits or had no readable text. They are left out rather than shown with old words.</>,
      limitations: <>Agencies set their own hours for "frequent": some mean the whole day, some only at rush hour. This page compares the wait they promise, not whether their routes keep it.</>,
    }} />
  );
  return (
    <DocsPageLayout width="wide" method={method}>
        <ResearchHeader title={FREQUENT_MEANS_DRAFT.heading} intro={<>{FREQUENT_MEANS_DRAFT.intro!({ agencies: DATA.agencies.length, fifteen, faster, slower }).map(t => <p key={t}>{t}</p>)}</>} />
        <div className={`${DOCS_PAGE_COLUMN} mt-10 space-y-8`}>
          <dl className="grid grid-cols-3 gap-3">
            {figures.map(f => (
              <Card key={f.label} tone="surface" padding="tight">
                <dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">{f.label}</dt>
                <dd className="mt-1 text-3xl font-black tracking-tight">{f.value}</dd>
              </Card>
            ))}
          </dl>
          <div className={`${DOCS_WIDE_TABLE} ${STORY_CHART_PANEL} p-5 sm:p-8`}>
            <h2 className="text-xs font-black text-[var(--text-primary)]">What Each Agency Calls Frequent</h2>
            <SearchBox value={query} onChange={setQuery} placeholder={RC.agencySearch} className="mt-4" />
            <div className="mt-4">
              <SortableDataTable columns={COLUMNS} rows={rows} rowKey={r => r.name} caption="What each agency calls frequent" narrowFit />
            </div>
          </div>
        </div>
    </DocsPageLayout>
  );
}
