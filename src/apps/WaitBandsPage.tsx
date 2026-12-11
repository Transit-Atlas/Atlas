import { useMemo, useState } from 'react';
import { longDate } from '../../shared/dateText';
import { RESEARCH_PAGE_COPY as RC } from '../../shared/noticeCopy/researchPages';
import { MISSING_VALUE } from '../../shared/missingValue';
import { dayPlural } from '../../shared/rules/days';
import { headwayEvery } from '../../shared/headwayText';
import { countText, decimalText } from '../../shared/numberText';
import { DAY_TYPES, type DayType } from '../../shared/rules/days';
import { PERIOD_LABELS, type PeriodKey } from '../../shared/rules/periods';
import { WAIT_BANDS_DRAFT } from '../../shared/researchStories';
import DocsPageLayout, { DOCS_PAGE_COLUMN } from '../components/ui/DocsPageLayout';
import PillGroup from '../components/ui/PillGroup';
import SearchBox from '../components/ui/SearchBox';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import ResearchHeader from '../components/research/ResearchHeader';
import ResearchMethod from '../components/research/ResearchMethod';
import Card from '../components/ui/Card';
import { STORY_CHART_PANEL } from '../pages/pageStyles';
import WAIT_BANDS from '../data/wait-bands.json';

/**
 * CIV-4897 page #4 (CIV-1188's wait bands): for each agency, the share of its route-km in each wait band, by day and time of
 * day. Dev server only (src/apps/researchDrafts.ts). The figures are the 2026-12-09 rerun of
 * Atlas-Editorial research/wait-bands-2026-11 on release-mxg3fst5, the map's own filter, worst direction deciding.
 */
type Shares = [number, number, number, number, number, number, number];
interface WaitBandsAgency { slug: string; name: string; country: string; km: number; s: Record<DayType, Partial<Record<PeriodKey, Shares>>> }
const DATA = WAIT_BANDS as unknown as { release: string; releaseDate: string; agencies: WaitBandsAgency[]; countries: Record<string, Record<DayType, Partial<Record<PeriodKey, Shares>>>> };

/** The bands, in the data's order: a route counts once, in the shortest wait the map draws it at. */
const BANDS = ['Every 10 min', 'Every 15 min', 'Every 20 min', 'Every 30 min', 'Every 60 min', 'Slower', 'Not running'] as const;
const PERIODS: PeriodKey[] = ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'];
const COUNTRIES = ['Canada', 'United States'] as const;

const share = (x: number | undefined) => (x == null ? MISSING_VALUE : `${decimalText(x, 0)}%`);
/** Every 15 or better: the first two bands together. */
const frequentShare = (s: Shares | undefined) => (s ? s[0] + s[1] : null);

export default function WaitBandsPage() {
  const [day, setDay] = useState<DayType>('Weekday');
  const [period, setPeriod] = useState<PeriodKey>('amPeak');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DATA.agencies.filter(a => !q || a.name.toLowerCase().includes(q));
  }, [query]);

  const columns: SortableColumn<WaitBandsAgency>[] = [
    { key: 'name', header: RC.columns.agency, cell: a => a.name, rowHeader: true, className: 'min-w-48 font-normal', align: 'left' },
    { key: 'km', header: RC.waitBands.routeKm, cell: a => countText(a.km), worst: a => a.km },
    { key: 'frequent', header: RC.waitBands.frequent, cell: a => share(frequentShare(a.s[day][period]) ?? undefined), worst: a => frequentShare(a.s[day][period]) },
    ...BANDS.slice(2).map((label, i) => ({
      key: `b${i + 2}`, header: label, cell: (a: WaitBandsAgency) => share(a.s[day][period]?.[i + 2]), worst: (a: WaitBandsAgency) => a.s[day][period]?.[i + 2], narrowHide: true,
    })),
  ];

  const method = (
    <ResearchMethod parts={{
      dateConducted: <>{longDate(DATA.releaseDate)}, from that day’s Atlas map data.</>,
      sample: <>{countText(DATA.agencies.length)} agencies in Canada and the United States with routes the map draws.</>,
      sources: <>The schedules agencies publish, as Atlas maps them. Scheduled service only, not what actually ran.</>,
      whatCounted: <>Each route counts once, in the shortest wait the map draws it at for that day and time of day; the slower direction decides. "Slower" means it runs but less often than {headwayEvery(60)}. "Not running" means it has no service then. A route’s length is its longest drawn pattern, so branches that share a street aren’t counted twice. Patterns the map hides as irregular are left out.</>,
      limitations: <>A snapshot of {longDate(DATA.releaseDate)}. Agencies change their schedules, and a few large networks leave out many irregular routes, so their shares describe the regular network. Country totals are led by the largest systems.</>,
    }} />
  );

  return (
    <DocsPageLayout width="wide" method={method}>
        <ResearchHeader title={WAIT_BANDS_DRAFT.heading} intro={<>{WAIT_BANDS_DRAFT.intro!({ agencies: DATA.agencies.length }).map(t => <p key={t}>{t}</p>)}</>} />
        <div className={`${DOCS_PAGE_COLUMN} mt-10 space-y-8`}>
          <div className="flex flex-wrap gap-3">
            <PillGroup label={RC.waitBands.day} options={DAY_TYPES.map(d => [d, d] as const)} value={day} onChange={setDay} outlined />
            <PillGroup label={RC.waitBands.timeOfDay} options={PERIODS.map(p => [p, PERIOD_LABELS[p]] as const)} value={period} onChange={setPeriod} outlined />
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {COUNTRIES.map(c => (
              <Card key={c} tone="surface" padding="tight">
                <dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">{RC.waitBands.countryFrequent(c)}</dt>
                <dd className="mt-1 text-3xl font-black tracking-tight">{share(frequentShare(DATA.countries[c]?.[day]?.[period]) ?? undefined)}</dd>
              </Card>
            ))}
          </dl>
          <div className={`${STORY_CHART_PANEL} p-5 sm:p-8`}>
            <h2 className="text-xs font-black text-[var(--text-primary)]">Share of each agency’s route-km, {dayPlural(day)}, {PERIOD_LABELS[period]}</h2>
            <SearchBox value={query} onChange={setQuery} placeholder={RC.agencySearch} className="mt-4" />
            <div className="mt-4">
              <SortableDataTable columns={columns} rows={rows} rowKey={a => a.slug} defaultSort="frequent" caption="Share of route-km in each wait band" narrowFit />
            </div>
          </div>
        </div>
    </DocsPageLayout>
  );
}
