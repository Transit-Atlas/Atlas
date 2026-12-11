import { useMemo, useState } from 'react';
import { longDate } from '../../shared/dateText';
import { RESEARCH_PAGE_COPY as RC } from '../../shared/noticeCopy/researchPages';
import { MISSING_VALUE } from '../../shared/missingValue';
import { countText, decimalText, percentText } from '../../shared/numberText';
import { FARE_BUYS_DRAFT } from '../../shared/researchStories';
import DocsPageLayout, { DOCS_PAGE_COLUMN } from '../components/ui/DocsPageLayout';
import SearchBox from '../components/ui/SearchBox';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import ResearchHeader from '../components/research/ResearchHeader';
import ResearchMethod from '../components/research/ResearchMethod';
import Card from '../components/ui/Card';
import { STORY_CHART_PANEL } from '../pages/pageStyles';
import FARE_BUYS from '../data/fare-buys.json';

/**
 * CIV-4897 page #1 under CIV-4900 (Ryan picked 1: fare data and index pages, no story): each agency's adult single fare
 * and fare cap with its surveyed-on date, and the CIV-1554 fare bands against service. Dev server only (researchDrafts.ts).
 * Never how to pay, buy or apply: no fare media, cards, apps or sale points. Re-checked 2026-12-09 (Atlas-Editorial
 * research/civ1554-fare-buys-2026-11-15; fare-inventory-2026-09-30).
 */
interface FareRow { name: string; country: string; region: string | null; fare: number; currency: string; capping: boolean; cap: string | null; surveyedOn: string }
interface FareBand { band: string; n: number; share_any15: number; med_every30: number; med_week_hours: number }
const DATA = FARE_BUYS as unknown as { checkedAt: string; studyDate: string; rows: FareRow[]; bands: Record<'US' | 'Canada', { n: number; median: number; bands: FareBand[] }> };

const fareText = (r: Pick<FareRow, 'fare' | 'currency'>) => (r.fare === 0 ? RC.fareBuys.free : `$${decimalText(r.fare, 2)} ${r.currency}`);
const bandText = (band: string, currency: string) => {
  const [lo, hi] = band.split('-').map(Number);
  return hi >= 99 ? `$${decimalText(lo, 2)} ${currency} and up` : lo === 0 ? `Under $${decimalText(hi, 2)} ${currency}` : `$${decimalText(lo, 2)}–${decimalText(hi - 0.01, 2)} ${currency}`;
};

const COLUMNS: SortableColumn<FareRow>[] = [
  { key: 'name', header: RC.columns.agency, cell: r => r.name, rowHeader: true, className: 'min-w-40 font-normal', align: 'left' },
  { key: 'country', header: RC.columns.country, cell: r => r.country, align: 'left', narrowHide: true },
  { key: 'fare', header: RC.fareBuys.fare, cell: fareText, worst: r => r.fare },
  { key: 'cap', header: RC.fareBuys.cap, cell: r => (r.capping ? r.cap ?? RC.fareBuys.capStated : MISSING_VALUE), align: 'left', narrowHide: true },
  { key: 'surveyed', header: RC.fareBuys.surveyedOn, cell: r => longDate(r.surveyedOn), worst: r => -Date.parse(r.surveyedOn) },
];

const bandColumns = (currency: string): DataTableColumn<FareBand>[] => [
  { key: 'band', header: RC.fareBuys.fare, cell: b => bandText(b.band, currency), rowHeader: true, className: 'font-normal' },
  { key: 'n', header: RC.columns.agencies, cell: b => b.n },
  { key: 'any15', header: RC.fareBuys.anyFrequent, cell: b => percentText(b.share_any15) },
  { key: 'hours', header: RC.fareBuys.weekHours, cell: b => decimalText(b.med_week_hours, 1) },
];

const COUNTRIES = [['US', 'United States', 'USD'], ['Canada', 'Canada', 'CAD']] as const;

export default function FareBuysPage() {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DATA.rows.filter(r => !q || r.name.toLowerCase().includes(q));
  }, [query]);
  const capped = DATA.rows.filter(r => r.capping).length;
  const rechecked = DATA.rows.filter(r => r.surveyedOn === DATA.checkedAt).length;
  const method = (
    <ResearchMethod parts={{
      dateConducted: <>Fares surveyed {longDate('2026-09-29')}; {countText(rechecked)} checked again {longDate(DATA.checkedAt)}. Each row gives its own date. Service figures from Atlas’s map data of {longDate(DATA.studyDate)}.</>,
      sample: <>{countText(DATA.rows.length)} agencies in Canada and the United States with one adult single fare, or no fare at all. Agencies whose fare varies by zone or route are left out.</>,
      sources: <>Only an agency’s own fare page or fare bylaw counted.</>,
      whatCounted: <>The fare is the lowest adult single-ride fare the agency lists. A fare cap counts only where the agency’s own page states one; a dash means none was stated in what we read, not that there is none. Fares are compared only within a country, in its own currency.</>,
      limitations: <>Fares change, and most rows date from the first survey. The service figures count weekly hours of service on an average route-kilometre, from scheduled service only.</>,
    }} />
  );
  return (
    <DocsPageLayout width="wide" method={method}>
        <ResearchHeader title={FARE_BUYS_DRAFT.heading} intro={<>{FARE_BUYS_DRAFT.intro!({ agencies: DATA.rows.length }).map(t => <p key={t}>{t}</p>)}</>} />
        <div className={`${DOCS_PAGE_COLUMN} mt-10 space-y-8`}>
          <dl className="grid grid-cols-3 gap-3">
            <Card tone="surface" padding="tight"><dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">Median fare, United States</dt><dd className="mt-1 text-3xl font-black tracking-tight">{fareText({ fare: DATA.bands.US.median, currency: 'USD' })}</dd></Card>
            <Card tone="surface" padding="tight"><dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">Median fare, Canada</dt><dd className="mt-1 text-3xl font-black tracking-tight">{fareText({ fare: DATA.bands.Canada.median, currency: 'CAD' })}</dd></Card>
            <Card tone="surface" padding="tight"><dt className="text-xs font-bold leading-5 text-[var(--text-muted)]">State a fare cap</dt><dd className="mt-1 text-3xl font-black tracking-tight">{capped}</dd></Card>
          </dl>
          {COUNTRIES.map(([key, name, currency]) => (
            <div key={key} className={`${STORY_CHART_PANEL} p-5 sm:p-8`}>
              <h2 className="text-xs font-black text-[var(--text-primary)]">Fare and Service, {name}</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{countText(DATA.bands[key].n)} agencies with a single fare and service figures.</p>
              <div className="mt-4"><DataTable layout="fill" columns={bandColumns(currency)} rows={DATA.bands[key].bands} rowKey={b => b.band} caption={`Fare and service, ${name}`} /></div>
            </div>
          ))}
          <div className={`${STORY_CHART_PANEL} p-5 sm:p-8`}>
            <h2 className="text-xs font-black text-[var(--text-primary)]">Each Agency’s Fare</h2>
            <SearchBox value={query} onChange={setQuery} placeholder={RC.agencySearch} className="mt-4" />
            <div className="mt-4">
              <SortableDataTable columns={COLUMNS} rows={rows} rowKey={r => r.name} caption="Each agency’s fare" narrowFit />
            </div>
          </div>
        </div>
    </DocsPageLayout>
  );
}
