import { useMemo, useState } from 'react';
import { longDate } from '../../shared/dateText';
import { RESEARCH_PAGE_COPY as RC } from '../../shared/noticeCopy/researchPages';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, percentText } from '../../shared/numberText';
import { headwayEvery, headwayOrBetter } from '../../shared/headwayText';
import { keepLastWordsTogether } from '../../shared/routeCardRowTypes';
import { FARE_FREE_DRAFT } from '../../shared/researchStories';
import DocsPageLayout, { DOCS_PAGE_COLUMN, DOCS_WIDE_TABLE } from '../components/ui/DocsPageLayout';
import SearchBox from '../components/ui/SearchBox';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import ResearchHeader from '../components/research/ResearchHeader';
import ResearchMethod from '../components/research/ResearchMethod';
import { STORY_CHART_PANEL } from '../pages/pageStyles';
import FARE_FREE from '../data/fare-free-frequency.json';

/**
 * CIV-4897 page #2 under CIV-4900 (Ryan picked 1: data and index pages, no story): every fare-free agency with how often its
 * routes come at weekday midday, and the groups compared on the same agencies as the 2026-11-20 run. Dev server only.
 * Never how to pay, buy or apply. Rerun 2026-12-09 on release-mxg3fst5 (Atlas-Editorial research/civ1559-*).
 */
interface FreeRow { name: string; country: string; group: string; type: string | null; routes: number; share15: number | null; medianWait: number | null; surveyedOn: string; status: string; endDate: string | null }
interface GroupFigures { n: number; mean_share_midday: number; any_midday: number; median_midday_headway: number; sunday: number }
const DATA = FARE_FREE as unknown as { release: string; releaseDate: string; agenciesSame: number; same: { after: Record<string, GroupFigures> }; index: FreeRow[] };

/** Only agencies still fare-free, fully or in part; "unclear" and "paid now" rows are left out. */
const ROWS = DATA.index.filter(r => ['fare-free', 'fare-free-unchecked', 'partly-free'].includes(r.group));
const GROUP_LABEL: Record<string, string> = { 'fare-free': 'Fare-free', 'fare-free-unchecked': 'Fare-free', 'partly-free': 'Partly fare-free' };
const TYPE_LABEL: Record<string, string> = { general: 'Whole network', campus: 'Campus', 'resort-shuttle': 'Resort shuttle', 'downtown-circulator': 'Downtown circulator' };

const COLUMNS: SortableColumn<FreeRow>[] = [
  { key: 'name', header: RC.columns.agency, cell: r => r.name, rowHeader: true, className: 'min-w-40 font-normal', align: 'left' },
  { key: 'group', header: RC.fareFree.fare, cell: r => GROUP_LABEL[r.group], align: 'left', narrowHide: true },
  { key: 'type', header: RC.fareFree.service, cell: r => (r.type ? TYPE_LABEL[r.type] ?? r.type : MISSING_VALUE), align: 'left', narrowHide: true },
  { key: 'routes', header: RC.columns.routes, cell: r => r.routes, worst: r => r.routes },
  { key: 'share', header: RC.fareFree.shareFrequent, cell: r => (r.share15 == null ? MISSING_VALUE : percentText(r.share15)), worst: r => r.share15 },
  { key: 'wait', header: RC.fareFree.typicalWait, cell: r => (r.medianWait == null ? MISSING_VALUE : headwayEvery(Math.round(r.medianWait))), worst: r => r.medianWait },
  { key: 'surveyed', header: RC.fareFree.surveyedOn, cell: r => longDate(r.surveyedOn), narrowHide: true },
];

interface GroupRow { key: string; label: string; g: GroupFigures }
const GROUPS: GroupRow[] = [
  ['fare-free, general', 'Fare-free, whole network'], ['fare-free, campus/circ/resort', 'Fare-free campus, resort and downtown shuttles'],
  ['partly free', 'Partly fare-free'], ['paid', 'Paid fare'],
].map(([key, label]) => ({ key, label, g: DATA.same.after[key] }));
const GROUP_COLUMNS: DataTableColumn<GroupRow>[] = [
  { key: 'label', header: RC.columns.agencies, cell: r => r.label, rowHeader: true, className: 'font-normal' },
  { key: 'n', header: RC.columns.count, cell: r => r.g.n },
  { key: 'share', header: RC.fareFree.groupShare, cell: r => percentText(r.g.mean_share_midday) },
  { key: 'wait', header: RC.fareFree.medianWait, cell: r => keepLastWordsTogether(headwayEvery(Math.round(r.g.median_midday_headway))) },
];

export default function FareFreePage() {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ROWS.filter(r => !q || r.name.toLowerCase().includes(q));
  }, [query]);
  const method = (
    <ResearchMethod parts={{
      dateConducted: <>Service from Atlas’s map data of {longDate(DATA.releaseDate)}. Each agency’s fare was checked on its own page on the date in its row.</>,
      sample: <>{countText(ROWS.length)} agencies in Canada and the United States that run some or all of their service fare-free. The group table uses the same {countText(DATA.agenciesSame)} agencies as the first run, so newly added agencies don’t move it.</>,
      sources: <>Fare-free status from each agency’s own page, or a recent news report where its page couldn’t be read. Service from the schedules agencies publish, as Atlas maps them.</>,
      whatCounted: <>Weekday midday only. A route counts when the map shows it {headwayOrBetter(15)} at midday. The typical wait is the middle of the agency’s routes’ midday waits.</>,
      notFound: <>Some agencies’ pages couldn’t be read again; their rows keep the date they were last surveyed. A few fare-free programs have announced end dates and may change.</>,
      limitations: <>Scheduled service only, not what actually ran. Fare-free programs start and end, so this is a snapshot.</>,
    }} />
  );
  return (
    <DocsPageLayout width="wide" method={method}>
        <ResearchHeader title={FARE_FREE_DRAFT.heading} intro={<>{FARE_FREE_DRAFT.intro!({ agencies: ROWS.length }).map(t => <p key={t}>{t}</p>)}</>} />
        <div className={`${DOCS_PAGE_COLUMN} mt-10 space-y-8`}>
          <div className={`${DOCS_WIDE_TABLE} ${STORY_CHART_PANEL} p-5 sm:p-8`}>
            <h2 className="text-xs font-black text-[var(--text-primary)]">Fare-Free and Paid Agencies at Midday</h2>
            <div className="mt-4"><DataTable layout="fill" narrowFit columns={GROUP_COLUMNS} rows={GROUPS} rowKey={r => r.key} caption="Fare-free and paid agencies at midday" /></div>
          </div>
          <div className={`${DOCS_WIDE_TABLE} ${STORY_CHART_PANEL} p-5 sm:p-8`}>
            <h2 className="text-xs font-black text-[var(--text-primary)]">Each Fare-Free Agency</h2>
            <SearchBox value={query} onChange={setQuery} placeholder={RC.agencySearch} className="mt-4" />
            <div className="mt-4">
              <SortableDataTable columns={COLUMNS} rows={rows} rowKey={r => r.name} caption="Each fare-free agency" narrowFit />
            </div>
          </div>
        </div>
    </DocsPageLayout>
  );
}
