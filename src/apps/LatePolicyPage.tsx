import { longDate } from '../../shared/dateText';
import { RESEARCH_PAGE_COPY as RC } from '../../shared/noticeCopy/researchPages';
import { countText } from '../../shared/numberText';
import { LATE_DEFINITION } from '../../shared/liveWording';
import { LATE_STORY_DRAFT } from '../../shared/researchStories';
import { type SortableColumn } from '../components/ui/SortableDataTable';
import AgencyTablePage from '../components/research/AgencyTablePage';
import ResearchMethod from '../components/research/ResearchMethod';
import { UNDERLINED_LINK } from '../pages/pageStyles';
import LATE_POLICIES from '../data/late-policies.json';

import { PRODUCT_NAMES } from '../../shared/pageNames';
/**
 * CIV-4897 page #3: how agencies define a late bus, in their own words, next to Atlas Live's own cutoff (LATE_DEFINITION,
 * shared/rules/live.ts). Dev server only (src/apps/researchDrafts.ts). From Atlas-Editorial research/agency-lateness-policy-study-2026-09,
 * each source fetched again on 2026-12-09; only windows found again are listed.
 */
interface LateRow { name: string; country: string; window: string; url: string; changed: boolean }
const DATA = LATE_POLICIES as { checkedAt: string; firstChecked: string; agencies: number; numeric: number; gapTest: number; checked: number; byCountry: Record<string, number>; rows: LateRow[] };

const COLUMNS: SortableColumn<LateRow>[] = [
  { key: 'name', header: RC.columns.agency, cell: r => r.name, rowHeader: true, className: 'min-w-40 font-normal', align: 'left' },
  { key: 'country', header: RC.columns.country, cell: r => r.country, align: 'left', narrowHide: true },
  { key: 'window', header: RC.late.rule, cell: r => r.window, align: 'left', grow: true },
  { key: 'source', header: RC.columns.source, cell: r => <a href={r.url} className={UNDERLINED_LINK} target="_blank" rel="noreferrer">{RC.columns.sourceLink}</a>, narrowHide: true },
];

export default function LatePolicyPage() {
  const figures = [
    { label: 'Agencies we read', value: DATA.agencies },
    { label: 'Publish a window in minutes', value: DATA.numeric },
    { label: 'Judge by the gap between buses', value: DATA.gapTest },
  ];
  const method = (
    <ResearchMethod parts={{
      dateConducted: <>{longDate(DATA.firstChecked)}; checked again {longDate(DATA.checkedAt)}.</>,
      sample: <>{countText(DATA.agencies)} agencies: {DATA.byCountry.Canada} in Canada, {DATA.byCountry['United States']} in the United States and {DATA.byCountry.France} in France, drawn at random from the agencies Atlas covers. Scheduled bus and rail service only; on-demand and paratransit are left out.</>,
      sources: <>Only the agency’s own pages and documents: service standards, performance reports and board papers. Each row links to its source.</>,
      whatCounted: <>A rule counts when it says, in minutes, how early or late a bus may be and still count as on time. {PRODUCT_NAMES.live}’s own rule, for comparison: late {LATE_DEFINITION}</>,
      notFound: <>{countText(DATA.agencies - DATA.checked)} agencies’ sources were gone or couldn’t be read again on {longDate(DATA.checkedAt)}; their rules are left out of the table, and the counts above count only what was found again.</>,
      limitations: <>These are the agencies’ own rules, not how their buses actually ran. Many rules sit in older documents that may since have been replaced.</>,
    }} />
  );
  return (
    <AgencyTablePage
      title={LATE_STORY_DRAFT.heading}
      intro={<>{LATE_STORY_DRAFT.intro!({ agencies: DATA.agencies, numeric: DATA.numeric, gapTest: DATA.gapTest }).map(t => <p key={t}>{t}</p>)}</>}
      method={method}
      figures={figures}
      tableTitle={RC.late.tableTitle}
      caption={RC.late.caption}
      columns={COLUMNS}
      rows={DATA.rows}
    />
  );
}
