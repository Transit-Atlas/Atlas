import { tabTitle } from '../../shared/pageNames';
import { agencyCount } from '../../shared/agencyGroups';
import { LOADING_LABEL } from '../../shared/noticeCopy';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAgencies } from '../hooks/useAgencies';
import { ATLAS_MODE } from '../../shared/config';
import { getAtlasMark, markAtlasOnce } from '../lib/performance';
import DiagnosticsPageLayout from './DiagnosticsPageLayout';
import PageSection, { PageTable, PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import DataTable, { FIXED_FIRST_COLUMN_REM, type DataTableColumn } from '../components/ui/DataTable';
import { DIAGNOSTICS_PERFORMANCE_COPY as C } from '../../shared/diagnosticsPerformanceCopy';
import { DIAGNOSTICS_PERFORMANCE_PATH, INTERNAL_GROUPS } from '../../shared/internalPages';
import Pill from '../components/ui/Pill';
import { MISSING_VALUE } from '../../shared/missingValue';
import FigureTile, { FigureTiles } from '../components/ui/FigureTile';
import { clsFromShifts, clsText, goodThresholdText, inpFromEvents, vitalRating, type InteractionEvent, type LayoutShift, type VitalKey } from '../lib/webVitals';

interface PerformanceMetric {
  label: string;
  value: string;
  detail?: string;
  /** A Core Web Vital, shown against Google's thresholds (src/lib/webVitals.ts). */
  vital?: VitalKey;
  raw?: number | null;
}

function formatMs(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? C.notAvailable : C.ms(Math.round(value));
}

const msMetric = (value: number | null | undefined) => ({ value: formatMs(value), raw: value ?? null });

function readMetrics(): PerformanceMetric[] {
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const paints = performance.getEntriesByType('paint');
  const fcp = paints.find(entry => entry.name === 'first-contentful-paint')?.startTime;

  const M = C.metrics;
  return [
    { label: M.ttfb, vital: 'ttfb', ...msMetric(navigation?.responseStart ? navigation.responseStart - navigation.requestStart : null) },
    { label: M.fcp, vital: 'fcp', ...msMetric(fcp) },
    { label: M.domInteractive, value: formatMs(navigation?.domInteractive) },
    { label: M.domContentLoaded, value: formatMs(navigation?.domContentLoadedEventEnd) },
    { label: M.load, value: formatMs(navigation?.loadEventEnd), detail: M.loadDetail },
    { label: M.lcp, vital: 'lcp', value: M.lcpWaiting, detail: M.lcpDetail },
    { label: M.inp, vital: 'inp', value: M.inpWaiting, detail: M.inpDetail },
    { label: M.cls, vital: 'cls', value: C.notAvailable, detail: M.clsDetail },
    { label: M.appReady, value: formatMs(getAtlasMark('app-ready')) },
    { label: M.catalogReady, value: formatMs(getAtlasMark('agency-catalog-ready')) },
    { label: M.networkReady, value: formatMs(getAtlasMark('network-data-ready')) },
    { label: M.transfer, value: navigation?.transferSize ? C.kb(Math.round(navigation.transferSize / 1024)) : C.notAvailable },
  ];
}

/** The page's sections, for their headings and the side menu. */
const SECTIONS = [
  { id: 'performance-page', label: C.sections.page },
  { id: 'performance-metrics-heading', label: C.sections.metrics },
] as const;

export default function DiagnosticsPerformancePage() {
  const { agencies, agenciesLoadState } = useAgencies();
  const [metrics, setMetrics] = useState<PerformanceMetric[]>(readMetrics);
  const [lcp, setLcp] = useState<number | null>(null);
  const [inp, setInp] = useState<number | null>(null);
  const [cls, setCls] = useState<number | null>(null);

  useEffect(() => {
    markAtlasOnce('app-ready');
  }, []);

  const refreshMetrics = useCallback(() => {
    setMetrics(readMetrics());
  }, []);

  useEffect(() => {
    refreshMetrics();
  }, [agenciesLoadState, refreshMetrics]);

  useEffect(() => {
    if (!('PerformanceObserver' in window)) return;
    const observer = new PerformanceObserver(list => {
      const entries = list.getEntries();
      const latest = entries.at(-1);
      if (latest) {
        setLcp(latest.startTime);
        refreshMetrics();
      }
    });
    try {
      observer.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      return undefined;
    }
    return () => observer.disconnect();
  }, [refreshMetrics]);

  // INP and CLS, observed while this page is open (CIV-2076).
  useEffect(() => {
    if (!('PerformanceObserver' in window)) return;
    const events: InteractionEvent[] = [];
    const shifts: LayoutShift[] = [];
    const observers: PerformanceObserver[] = [];
    const watch = (type: string, onEntries: (entries: PerformanceEntry[]) => void, extra: Record<string, unknown> = {}) => {
      const observer = new PerformanceObserver(list => onEntries(list.getEntries()));
      try {
        observer.observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
        observers.push(observer);
      } catch { /* the browser doesn't report this entry type */ }
    };
    watch('event', entries => {
      events.push(...(entries as unknown as InteractionEvent[]).map(e => ({ interactionId: e.interactionId, duration: e.duration })));
      setInp(inpFromEvents(events));
    }, { durationThreshold: 16 });
    watch('layout-shift', entries => {
      shifts.push(...(entries as unknown as LayoutShift[]).map(e => ({ startTime: e.startTime, value: e.value, hadRecentInput: e.hadRecentInput })));
      setCls(clsFromShifts(shifts));
    });
    if (observers.length) setCls(c => c ?? 0);
    return () => observers.forEach(o => o.disconnect());
  }, []);

  const rows = useMemo(
    () => metrics.map(metric => {
      if (metric.vital === 'lcp') return { ...metric, value: formatMs(lcp), raw: lcp };
      if (metric.vital === 'inp' && inp != null) return { ...metric, value: formatMs(inp), raw: inp };
      if (metric.vital === 'cls') return { ...metric, value: clsText(cls), raw: cls };
      return metric;
    }),
    [metrics, lcp, inp, cls],
  );

  // CIV-5806 (Ryan, 2026-12-14, "should we redesign this too using this look at the top", picked "1"): the three Core Web
  // Vitals as the usage page's shared tiles, Time to first byte and First paint below; the full table stays. Not asked for:
  // each tile's note shown on hover (the table's Note column), and a dash with the waiting line before a reading.
  const tile = (key: VitalKey) => {
    const m = rows.find(r => r.vital === key)!;
    const rating = vitalRating(key, m.raw);
    // No reading yet: a dash, and the table's waiting line ("Click or type to capture") under it.
    return <FigureTile key={key} name={m.label} value={rating ? m.value : MISSING_VALUE} note={rating ?? m.value} hint={m.detail} />;
  };

  const page = INTERNAL_GROUPS.flatMap(g => g.pages).find(x => x.path === DIAGNOSTICS_PERFORMANCE_PATH)!;
  useEffect(() => { document.title = tabTitle(page.title); }, [page.title]);
  const facts: Array<{ label: string; value: ReactNode }> = [
    { label: C.facts.mode, value: ATLAS_MODE },
    { label: C.facts.agencies, value: agenciesLoadState === 'ready' ? agencyCount(agencies) : LOADING_LABEL },
    // A long path has no spaces to wrap at: it shortens with "…", full path on hover (#1101).
    { label: C.facts.url, value: <span className="block max-w-[24rem] truncate" title={window.location.pathname}>{window.location.pathname}</span> },
    { label: C.facts.captured, value: new Date().toLocaleTimeString() },
  ];
  const factColumns: DataTableColumn<(typeof facts)[number]>[] = [
    // The section is titled This Page, so its label column doesn't say it again on screen (CIV-4346).
    { key: 'label', header: <span className="sr-only">{C.sections.page}</span>, rowHeader: true, width: FIXED_FIRST_COLUMN_REM, className: 'font-normal', cell: f => f.label },
    { key: 'value', header: C.columns.value, cell: f => f.value },
  ];
  const metricColumns: DataTableColumn<PerformanceMetric>[] = [
    { key: 'label', header: C.columns.measurement, rowHeader: true, width: FIXED_FIRST_COLUMN_REM, className: 'font-normal whitespace-nowrap', cell: m => m.label },
    { key: 'detail', header: C.columns.note, align: 'left', grow: true, cell: m => m.detail ?? '' },
    { key: 'value', header: C.columns.value, className: 'whitespace-nowrap', cell: m => m.value },
    { key: 'good', header: C.columns.good, className: 'whitespace-nowrap', cell: m => (m.vital ? goodThresholdText(m.vital) : '') },
    { key: 'rating', header: C.columns.rating, className: 'whitespace-nowrap', cell: m => (m.vital ? vitalRating(m.vital, m.raw) ?? '' : '') },
  ];

  return (
    <DiagnosticsPageLayout path={DIAGNOSTICS_PERFORMANCE_PATH} title={page.title} items={SECTIONS}>
      <PageTitle>{page.title}</PageTitle>
      <p className={PAGE_LEAD}>{page.description}</p>
      <div className="mt-6">
        <Pill tone="outline" size="segment" onClick={() => window.location.reload()}>{C.reload}</Pill>
      </div>
      <FigureTiles top={(['lcp', 'inp', 'cls'] as const).map(tile)} bottom={(['ttfb', 'fcp'] as const).map(tile)} />
      <PageSection id={SECTIONS[0].id} title={SECTIONS[0].label}>
        <PageTable>
          <DataTable layout="page" caption={SECTIONS[0].label} columns={factColumns} rows={facts} rowKey={f => f.label} />
        </PageTable>
      </PageSection>
      <PageSection id={SECTIONS[1].id} title={SECTIONS[1].label} intro={C.metricsIntro}>
        <PageTable>
          <DataTable layout="page" caption={SECTIONS[1].label} columns={metricColumns} rows={rows} rowKey={m => m.label} />
        </PageTable>
      </PageSection>
    </DiagnosticsPageLayout>
  );
}
