import type { AtlasStore, McpAgency, McpAgencyMeta, McpFeature, McpStop, IndexedAgency, McpHistoryAgency, McpStoppedRoute } from './mcpStore';
import { stopPeriodBitsOf } from './mcpStore';
import type { DayType } from './rules/days';
import type { StudioBeforeAfterFile } from './studioBeforeAfter';
import type { ServiceDateTable } from './serviceDates';
import { DAY_TYPES, dayTypeOfDate } from './rules/days';
import { dayNumber, ymdOf } from './dayNumbers';
import { isoDate } from './dateText';
import type { StudioVehiclesFile } from './studioVehicles';
import { agencyShows } from './agencyShows';
import { isRouteFeature, isStopFeature } from './routeGeometry';

/** An in-memory store (CIV-1840): tests, and anything that already holds the data. Same answers as the disk store from the same data. */
export interface MemoryData {
  catalog: McpAgency[];
  meta?: Record<string, McpAgencyMeta>;
  /** Each agency's route file features, as published (LineStrings and Points). */
  files: Record<string, Array<{ geometry: { type: string; coordinates?: [number, number] } | null; properties: Record<string, unknown> }>>;
  index?: IndexedAgency[] | null;
  history?: McpHistoryAgency[] | null;
  comparisons?: Record<string, StudioBeforeAfterFile>;
  vehicles?: Record<string, StudioVehiclesFile>;
  stopped?: Record<string, McpStoppedRoute[]>;
  serviceDates?: ServiceDateTable;
  ordinaryDays?: Record<string, Record<string, DayType[]>>;
  routeLastDays?: Record<string, Record<string, string>>;
}

/** A date table where every date from `from` (YYYYMMDD) runs its ordinary day (CIV-7507), for a test that asks about "now". */
export function ordinaryDates(slug: string, from: string, days = 7): ServiceDateTable {
  const dates = Array.from({ length: days }, (_, i) => DAY_TYPES.indexOf(dayTypeOfDate(isoDate(ymdOf(dayNumber(from) + i))!)));
  return { from, days, agencies: { [slug]: { routes: [], patterns: DAY_TYPES.map((_, day) => ({ day })), dates } } };
}

export function memoryStore(d: MemoryData): AtlasStore {
  return {
    freeReads: true,
    async catalog() { return d.catalog.filter(a => agencyShows(a.slug, 'map', 'public')); },
    async available() { return new Set(Object.keys(d.files)); },
    async meta() { return new Map(d.catalog.map(a => [a.slug, d.meta?.[a.slug] ?? { shortName: '', parentAgency: null }])); },
    async routeFeatures(slug) { return (d.files[slug]?.filter(isRouteFeature) as McpFeature[] | undefined) ?? null; },
    async stops(slug) {
      const all = d.files[slug];
      return all ? all.filter(isStopFeature).map((f): McpStop => ({ id: String(f.properties.stopId), name: String(f.properties.stopName ?? ''), lon: f.geometry!.coordinates![0], lat: f.geometry!.coordinates![1], routeIds: ((f.properties.routeIds as string[] | undefined) ?? []).map(String), ...(f.properties.parentStation ? { parent: String(f.properties.parentStation) } : {}), ...stopPeriodBitsOf(f.properties) })) : null;
    },
    async stoppedRoutes(slug) { return d.stopped?.[slug] ?? null; },
    async ordinaryDays(slug) { return d.ordinaryDays?.[slug] ?? null; },
    async routeLastDays(slug) { return d.routeLastDays?.[slug] ?? null; },
    async agenciesWithStopped() { return new Set(Object.keys(d.stopped ?? {})); },
    async serviceDates() { return d.serviceDates ?? null; },
    async index() { return d.index ?? null; },
    async historyIndex(slug) { const ag = d.history?.find(a => a.slug === slug); return ag ? ag.routes.map(r => [r.routeShortName, r.routeName ?? null]) : null; },
    async historyRoute(slug, i) { return d.history?.find(a => a.slug === slug)?.routes[i] ?? null; },
    async comparison(slug) { return d.comparisons?.[slug] ?? null; },
    async vehicles(slug) { return d.vehicles?.[slug] ?? null; },
  };
}
