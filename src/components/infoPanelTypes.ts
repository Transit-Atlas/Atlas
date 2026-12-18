import type { InfoFeatureFilter } from './InfoPanel';

/** The page the About panel shows. */
export type View = 'home' | 'agencies' | 'agency-detail' | 'outdated-schedule' | 'new-schedule-data' | 'corrected-data' | 'beta-rollout' | 'route-data-quality' | 'no-route-shape' | 'edge-gap-allowance' | 'weekday-variation' | 'route-rating' | 'official-data' | 'late-limit' | 'service-change' | 'temporary-schedule' | 'sources' | 'source-credit' | 'measurements' | 'measure-bunching' | 'measure-late';
export type AgencyListFilter = InfoFeatureFilter | 'outdated';
export interface HistoryAgencySummary { slug: string; name: string; region: string; routes: unknown[] }
