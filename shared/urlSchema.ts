import { PERIOD_KEYS } from './config';
import { LIVE_PERIOD_KEYS } from './rules/periods';
import type { DayType } from './rules/days';
import { NOW_PERIOD, type PeriodSetting } from './nowPeriod';
import { DAY_TYPES } from './dayTypes';
import type { DashboardBand } from './liveDashboard';
import { DEFAULT_NIGHT_GRADE, NIGHT_GRADE_STRICTEST, NIGHT_GRADE_WIDEST, type NightServiceFrequency } from './nightService';
import { DEFAULT_FREQUENT_GRADE, FREQUENT_GRADES, parseFrequentServiceDays, type FrequentServiceFrequency, type FrequentServiceWindow } from './frequentService';
import type { MapMeasure } from './liveTypes';
import { currentAgencyKey, currentAgencySlug } from './formerSlugs';
import { AREA_PARAM } from './areaIndex';
import { AGENCY_CARD_PARAM, LIVE_PATH } from './rules/paths';

/**
 * Every view's link parameters, declared once (CIV-1011 #11, CIV-1139): each one's key, the older names a shared
 * link may still use, how a value is read (an unusable value counts as absent) and how it is written (null leaves
 * it out). Views read their link with `readLink` and write it with `linkUpdate`, so two views that share a key
 * share its meaning. Saved preferences stay with their settings: a value read here only says what the link asked for.
 *
 * The map's agency, mode, Compare, card and History codecs need more than one key or the catalog, so they live in
 * shareUrlState.ts; the share-link builders import their key names from there.
 */
export interface UrlParam<T> {
  /** The key written to the URL. */
  key: string;
  /** Older keys still read, after `key` (e.g. ?headway= and ?max= for ?h=). */
  aliases?: readonly string[];
  /** CIV-4683: writing `key` also removes the older keys, so a link never carries both (zoom=12 beside z=11.00). */
  dropAliases?: true;
  /** 'nonEmpty': `?h=` with no value is absent. 'any': the key alone counts (?span=). */
  presence: 'nonEmpty' | 'any';
  parse: (raw: string) => T | undefined;
  serialize: (value: T) => string | null;
}

const identity = (raw: string) => raw;
/** CIV-6349: a latitude (|value| <= 90, #846: past that MapLibre throws) or a longitude (any finite value, which MapLibre wraps). */
const coordinate = (raw: string, limit: number): number | undefined => {
  const value = parseFloat(raw);
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : undefined;
};

/** A value from a fixed list; `fallback` is the default, left out of the link. */
function oneOf<T extends string>(key: string, values: readonly T[], fallback: T | null, aliases?: readonly string[]): UrlParam<T> {
  return {
    key, aliases, presence: 'nonEmpty',
    parse: raw => ((values as readonly string[]).includes(raw) ? raw as T : undefined),
    serialize: value => (value === fallback ? null : value),
  };
}

/** Frequency in minutes; Infinity is "All" (all, inf or Infinity in a link). */
const headwayValue = {
  parse: (raw: string) => {
    if (raw === 'all' || raw === 'inf' || raw === 'Infinity') return Infinity;
    const n = Number(raw);
    return isFinite(n) && n > 0 ? n : undefined;
  },
  serialize: (value: number) => (value === Infinity ? 'all' : String(value)),
};

/** A direction id: a number. */
const direction: UrlParam<number> = {
  key: 'dir', presence: 'nonEmpty',
  parse: raw => (Number.isNaN(Number(raw)) ? undefined : Number(raw)),
  serialize: value => String(value),
};

/** Live's time bands in links: its six periods (CIV-5478). No All day (CIV-1097, CIV-1451). */
export const LIVE_BAND_IDS: readonly DashboardBand[] = LIVE_PERIOD_KEYS;
export const LIVE_MEASURE_IDS: readonly MapMeasure[] = ['late', 'runTime', 'extraWait', 'bunching'];
export const LIVE_SORT_IDS = ['late', 'runTime', 'bunching', 'delivered'] as const;
export type LiveSort = typeof LIVE_SORT_IDS[number];

/** The map (Frequency and Frequent Service; it stays mounted under every other view). */
export const MAP_URL = {
  /**
   * Frequency filter in minutes; Infinity is "All". Always written, 60 included: without it a link opens on
   * the viewer's saved frequency, not the sender's (#1141).
   */
  headway: { key: 'h', aliases: ['headway', 'max'], presence: 'nonEmpty', ...headwayValue } satisfies UrlParam<number>,
  /** Time period. Always written: without it a link opens on the current period (#1141). The map has no All day
   * (CIV-239): an old p=all link reads as absent and opens on the current period, as History does. */
  period: {
    key: 'p', aliases: ['period'], presence: 'nonEmpty',
    // CIV-4422: p=now is the Time picker's Now, which follows the clock.
    parse: raw => (raw === NOW_PERIOD || (PERIOD_KEYS as readonly string[]).includes(raw) ? raw as PeriodSetting : undefined),
    serialize: value => value,
  } satisfies UrlParam<PeriodSetting>,
  day: {
    key: 'day', aliases: ['d'], presence: 'nonEmpty',
    parse: raw => ((DAY_TYPES as readonly string[]).includes(raw) ? raw as DayType : undefined),
    serialize: value => value,
  } satisfies UrlParam<DayType>,
  /**
   * Irregular service hidden unless the link says span=0. Always written (span=1 when hidden): without it a
   * link opens on the viewer's saved choice (#1141).
   */
  hideSpan: {
    key: 'span', presence: 'any',
    parse: raw => raw !== '0',
    serialize: value => (value ? '1' : '0'),
  } satisfies UrlParam<boolean>,
  /** Part-time service hidden unless the link says limited=0. Always written (limited=1 when hidden), as span (#1141). */
  hideLimited: {
    key: 'limited', presence: 'any',
    parse: raw => raw !== '0',
    serialize: value => (value ? '1' : '0'),
  } satisfies UrlParam<boolean>,
  /** The open route card: agency::route[::branch:x]. A renamed or merged agency's old key opens its route (formerSlugs). */
  route: { key: 'route', presence: 'any', parse: raw => currentAgencyKey(raw, true), serialize: value => value || null } satisfies UrlParam<string>,
  /** The open stop card: agency::stopId. */
  stop: { key: 'stop', presence: 'any', parse: raw => currentAgencyKey(raw, false), serialize: value => value || null } satisfies UrlParam<string>,
  /** The open on-demand card: agency, or agency::zoneId. */
  onDemand: { key: 'ondemand', presence: 'any', parse: raw => currentAgencyKey(raw, false), serialize: value => value || null } satisfies UrlParam<string>,
  /** Debug only: extra routes drawn in distinct colours. Read on load, never written. */
  highlight: {
    key: 'highlight', presence: 'nonEmpty',
    parse: raw => raw.split(',').map(s => s.trim()).filter(Boolean),
    serialize: () => null,
  } satisfies UrlParam<string[]>,
  /** The shared view: all three or none (regionView.parseUrlView). Written as the map moves, rounded by regionView.urlView (#1519). */
  lat: { key: 'lat', presence: 'nonEmpty', parse: raw => coordinate(raw, 90), serialize: value => String(Number(value.toFixed(5))) } satisfies UrlParam<number>,
  lon: { key: 'lon', presence: 'nonEmpty', parse: raw => coordinate(raw, Infinity), serialize: value => String(Number(value.toFixed(5))) } satisfies UrlParam<number>,
  // CIV-4683: zoom= is the old name, still read from old links and dropped when the map writes z.
  zoom: { key: 'z', aliases: ['zoom'], dropAliases: true, presence: 'nonEmpty', parse: raw => (Number.isFinite(parseFloat(raw)) ? parseFloat(raw) : undefined), serialize: value => value.toFixed(2) } satisfies UrlParam<number>,
} as const;

/**
 * History's own Frequency and Time, in the map's keys and format (CIV-392, CIV-389), so a map link and a History
 * link read the same. History has no all-day view (CIV-1097): p=all reads as absent.
 */
export const HISTORY_VIEW_URL = {
  headway: MAP_URL.headway,
  /** The map's key and values, p=now included: History's Time offers Now as the map's does (CIV-4422). */
  period: MAP_URL.period,
  /**
   * CIV-1425: History's own day (Weekday, Saturday, Sunday), read and written only while the day picker flag is on.
   * Its own key, not the map's `day`, so a History link never changes the map's day. Always written, like the map's
   * `day` (CIV-1433): without it a link opens on the viewer's own day.
   */
  day: oneOf<DayType>('hday', DAY_TYPES, null),
} as const;

/** App-wide settings a link can carry. */
export const APP_URL = {
  /** Low-quality feeds hidden: written as 1 when on, left out when off. */
  hideLowQuality: { key: 'quality', presence: 'any', parse: raw => raw === '1', serialize: value => (value ? '1' : null) } satisfies UrlParam<boolean>,
  /** CIV-98: `?slowconnection=1` pretends the connection is slow, so the Data saver prompt can be tried on any browser. Read only. */
  forceSlowConnection: { key: 'slowconnection', presence: 'nonEmpty', parse: raw => raw === '1', serialize: () => null } satisfies UrlParam<boolean>,
} as const;

/** Night Service (/research/night). Written while Night is open; 60 is the default and left out. */
export const NIGHT_URL = {
  frequency: {
    key: 'nightFrequency', presence: 'nonEmpty',
    parse: (raw): NightServiceFrequency | undefined => (raw === String(NIGHT_GRADE_STRICTEST) ? NIGHT_GRADE_STRICTEST : raw === String(NIGHT_GRADE_WIDEST) ? NIGHT_GRADE_WIDEST : undefined),
    serialize: value => (value === DEFAULT_NIGHT_GRADE ? null : String(value)),
  } satisfies UrlParam<NightServiceFrequency>,
} as const;

/** Frequent Service (/research/frequent-service). Defaults (weekdays, every 15, daytime) are left out. */
export const FREQUENT_URL = {
  days: {
    key: 'days', presence: 'nonEmpty',
    parse: raw => { const days = parseFrequentServiceDays(raw); return days.length ? days : undefined; },
    serialize: value => (value.length === 1 && value[0] === 'Weekday' ? null : value.join(',')),
  } satisfies UrlParam<DayType[]>,
  frequency: {
    key: 'frequency', presence: 'nonEmpty',
    parse: (raw): FrequentServiceFrequency | undefined => FREQUENT_GRADES.find(g => g !== DEFAULT_FREQUENT_GRADE && String(g) === raw),
    serialize: value => (value === DEFAULT_FREQUENT_GRADE ? null : String(value)),
  } satisfies UrlParam<FrequentServiceFrequency>,
  window: oneOf<FrequentServiceWindow>('window', ['daytime', 'extended'], 'daytime'),
} as const;

/**
 * Live on the map (/apps/live). The map underneath owns route for its own card, but closes it in Live; Live's
 * band shares p with the map's period, since its values are the map's period names (CIV-1139).
 */
export const LIVE_MAP_URL = {
  route: { key: 'route', presence: 'any', parse: identity, serialize: value => value || null } satisfies UrlParam<string>,
  vehicle: { key: 'vehicle', presence: 'any', parse: identity, serialize: value => value || null } satisfies UrlParam<string>,
  group: { key: 'group', presence: 'any', parse: identity, serialize: value => value || null } satisfies UrlParam<string>,
  /** The route's time band. Always written while a route is open (no default: it opens on the current band). */
  // CIV-6349: the map's own period word and its old spelling.
  band: { ...oneOf<DashboardBand>(MAP_URL.period.key, LIVE_BAND_IDS, null, MAP_URL.period.aliases) } satisfies UrlParam<DashboardBand>,
  dir: direction,
  /** A stretch of the line: fromStopId~toStopId. */
  stretch: { key: 'stretch', presence: 'nonEmpty', parse: identity, serialize: value => value || null } satisfies UrlParam<string>,
  /** The route's details screen. */
  details: { key: 'view', presence: 'nonEmpty', parse: (raw): boolean | undefined => (raw === 'details' ? true : undefined), serialize: value => (value ? 'details' : null) } satisfies UrlParam<boolean>,
} as const;

/**
 * CIV-6367 (Ryan: "Then we need to unify that dont we"): Live's day is the map's own (Weekday, Saturday, Sunday), read and
 * written in the map's words both ways; All days, Live's default, is left out. Links from before: day=weekday opens
 * Weekday, and day=weekend opens All days, the one view that still counts both its days (a single Saturday or Sunday
 * would show half of what the link asked for).
 */
const liveDayFromLink = (raw: string): 'all' | DayType | undefined =>
  (DAY_TYPES as readonly string[]).includes(raw) ? raw as DayType : raw === 'weekday' ? 'Weekday' : raw === 'weekend' ? 'all' : undefined;

/** A Live route page (/live/...): its direction and which view of it. Explore is its own page under view=explore. */
export const LIVE_ROUTE_URL = {
  dir: direction,
  view: oneOf<'lite' | 'dashboard' | 'analysis' | 'explore'>('view', ['dashboard', 'analysis', 'explore'], 'lite'),
  /** Explore's day and band, cleared when the route page opens without them. */
  // CIV-6367: the map's day word both ways (replaces CIV-6349's one-way weekend reading).
  day: { ...oneOf<'all' | DayType>(MAP_URL.day.key, DAY_TYPES, 'all', MAP_URL.day.aliases), parse: liveDayFromLink },
  /** CIV-1451: a time period only, never All day (the map has none, CIV-1097). Always written; an old band=all link, or none,
   * opens on the agency's current period, as the map does. The Live map shares it. CIV-4422: band=now is Explore's Now. */
  // CIV-6349: one period word with the map: Live writes the map's ?p=; its old ?band= (and the map's ?period=) still read,
  // and are dropped when Live writes p, so a map link's period opens Live on the same period and back.
  band: { ...oneOf<DashboardBand | typeof NOW_PERIOD>(MAP_URL.period.key, [...LIVE_BAND_IDS, NOW_PERIOD], null, ['band', ...(MAP_URL.period.aliases ?? [])]), dropAliases: true },
} as const;

/** A Live report page's place (/apps/live/<agency>, /apps/live/<agency>/<route>); null for any other address. CIV-6349: read here, not by each page. */
export function parseLivePath(pathname: string): { agency: string; route: string | null } | null {
  const path = pathname.replace(/\/+$/, '');
  if (!path.startsWith(`${LIVE_PATH}/`)) return null;
  const parts = path.slice(LIVE_PATH.length + 1).split('/');
  if (parts.length > 2 || parts.some(p => !p)) return null;
  const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  return { agency: decode(parts[0]), route: parts[1] ? decode(parts[1]) : null };
}

/** CIV-6349: a page's slug from its address (/agencies/<slug>, /area/<slug>, /region/<slug>, /agency/<slug>); null for any other. */
export function parsePageSlug(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length).replace(/\/+$/, '');
  if (!rest || rest.includes('/')) return null;
  try { return decodeURIComponent(rest); } catch { return rest; }
}

/** CIV-6349: a link key read as its raw text, for a value its own module parses (?within=, ?back=), so it is still read here. */
export const rawParam = (key: string): UrlParam<string> => ({ key, presence: 'nonEmpty', parse: identity, serialize: value => value || null });

/** Dev and test switches a link can turn on: read once on load, never written by the site. */
export const LINK_SWITCHES = {
  /** The retired corridors layer, where its flag is on. */
  corridors: { key: 'corridors', presence: 'nonEmpty', parse: raw => raw === '1' || undefined, serialize: () => null } satisfies UrlParam<true>,
  /** Developer hints (devHints). */
  dev: { key: 'dev', presence: 'nonEmpty', parse: raw => raw === '1' || undefined, serialize: () => null } satisfies UrlParam<true>,
  /** History Compare's trial (dev builds). */
  historyCompare: { key: 'historyCompare', presence: 'nonEmpty', parse: raw => raw === '1' || undefined, serialize: () => null } satisfies UrlParam<true>,
  /** The line-width trial's option (CIV-4919, dev builds). */
  lineWidth: { key: 'lineWidth', presence: 'nonEmpty', parse: raw => (raw === '1' || raw === '2' || raw === '3' ? Number(raw) as 1 | 2 | 3 : undefined), serialize: () => null } satisfies UrlParam<1 | 2 | 3>,
} as const;

/** A Live agency page: its routes table's sort. */
export const LIVE_AGENCY_URL = {
  sort: oneOf<LiveSort>('sort', LIVE_SORT_IDS, 'late'),
} as const;

// ---- Keys written by the codecs in shareUrlState.ts and the views' own effects (one place for every link key) ----

export const AGENCIES_PARAM = 'agencies';
export const HIDE_AGENCIES_PARAM = 'hide';
export const MODES_PARAM = 'm';
export const COMPARE_DAY_PARAM = 'cday';
export const COMPARE_PERIOD_PARAM = 'cp';
export const COMPARE_HEADWAY_PARAM = 'ch';
export const HISTORY_AGENCY_PARAM = 'agency';
/** CIV-6324: Studio's agency link word (/studio?agency=miway, CIV-1828) is History's, one key for both. */
export const STUDIO_AGENCY_PARAM = HISTORY_AGENCY_PARAM;
export const HISTORY_ROUTE_PARAM = 'hroute';
export const HISTORY_YEAR_PARAM = 'year';
export const HISTORY_REGION_PARAM = 'region';

/** An agency slug from a link: [a-z0-9-] (any case), a renamed agency's old slug read as its current one; anything else is ignored. */
const agencySlugValue = (raw: string): string | undefined => {
  const slug = raw.trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(slug) ? currentAgencySlug(slug) : undefined;
};
const agencyLink = (key: string, alias: string): UrlParam<string> =>
  ({ key, aliases: [alias], presence: 'nonEmpty', parse: agencySlugValue, serialize: value => value || null });
/**
 * CIV-6349 (Ryan: "Do we need to see if this issue is bigger than just Studio"): the agency a link names is one word read
 * the same way on every page. The map's agency card writes ?operator= (CIV-919); History and Studio write ?agency=. Each
 * page reads its own spelling first and the other as its alias, so a link written either way opens that agency anywhere.
 */
export const AGENCY_LINK = {
  /** The map's agency card. */
  card: agencyLink(AGENCY_CARD_PARAM, HISTORY_AGENCY_PARAM),
  /** History's and Studio's agency. */
  page: agencyLink(HISTORY_AGENCY_PARAM, AGENCY_CARD_PARAM),
} as const;
export const HISTORY_ROUTE_QUERY_PARAM = 'rq';
export const HISTORY_ROUTE_MODE_PARAM = 'rmode';
export const FULL_DAY_OPEN_PARAM = 'fullday';
export const FULL_DAY_DIRECTION_PARAM = 'fdir';
export const ROUTE_CHOOSER_PARAM = 'routes';
/**
 * The back target in the link (CIV-919), so a reload keeps "← Route 504": `from=route:<route key>`,
 * `from=agency:<slug>` or `from=ondemand:<selection>` (stopBack.ts). The map needs no param.
 */
export const STOP_BACK_PARAM = 'from';
/** Bustang's distance choice in its link (?within=800); 400, the default, is left out (bustangConnections.ts). */
export const BUSTANG_WITHIN_PARAM = 'within';

/**
 * CIV-2179 (Ryan, 2026-11-23: "Is the order of the URL perameters good?" / "Just in general I meant" → "Yes" to one
 * fixed order): every link is written place first, then route, then day and time, then filters, so every link reads
 * the same way. Reading stays order-free, so an old link opens the same view. A key not listed keeps its place after
 * these, in the order it was written.
 */
export const URL_PARAM_ORDER: readonly string[] = [
  // Place: the agency, the area or selection, and where the map is.
  AGENCY_CARD_PARAM, HISTORY_AGENCY_PARAM, AREA_PARAM, HISTORY_REGION_PARAM, AGENCIES_PARAM, HIDE_AGENCIES_PARAM,
  MAP_URL.lat.key, MAP_URL.lon.key, MAP_URL.zoom.key,
  // Route: what is open on it (route, stop, zone, vehicle), its direction, the part of it and the view of it.
  MAP_URL.route.key, HISTORY_ROUTE_PARAM, HISTORY_ROUTE_QUERY_PARAM, HISTORY_ROUTE_MODE_PARAM, ROUTE_CHOOSER_PARAM,
  MAP_URL.stop.key, STOP_BACK_PARAM, MAP_URL.onDemand.key, MAP_URL.highlight.key, LIVE_MAP_URL.vehicle.key, LIVE_MAP_URL.group.key,
  LIVE_MAP_URL.dir.key, FULL_DAY_OPEN_PARAM, FULL_DAY_DIRECTION_PARAM, LIVE_MAP_URL.stretch.key,
  LIVE_ROUTE_URL.view.key,
  // Day and time.
  MAP_URL.day.key, HISTORY_VIEW_URL.day.key, FREQUENT_URL.days.key, HISTORY_YEAR_PARAM, MAP_URL.period.key,
  FREQUENT_URL.window.key, COMPARE_DAY_PARAM, COMPARE_PERIOD_PARAM,
  // Filters and settings.
  MAP_URL.headway.key, COMPARE_HEADWAY_PARAM, MAP_URL.hideSpan.key, MAP_URL.hideLimited.key, MODES_PARAM, APP_URL.hideLowQuality.key,
  FREQUENT_URL.frequency.key, NIGHT_URL.frequency.key, BUSTANG_WITHIN_PARAM, LIVE_AGENCY_URL.sort.key,
  APP_URL.forceSlowConnection.key,
];

const PARAM_RANK = new Map(URL_PARAM_ORDER.map((key, i) => [key, i]));

/** The params in URL_PARAM_ORDER (stable: an unlisted key, or a key listed twice, keeps its written place). */
export function orderUrlParams(sp: URLSearchParams): URLSearchParams {
  const entries = [...sp.entries()].map((e, i) => ({ e, i, rank: PARAM_RANK.get(e[0]) ?? URL_PARAM_ORDER.length }));
  entries.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return new URLSearchParams(entries.map(x => x.e));
}

type AnyUrlParam = Pick<UrlParam<never>, 'key' | 'aliases' | 'presence'>;

function rawValue(search: string | URLSearchParams, param: AnyUrlParam): string | null {
  const sp = typeof search === 'string' ? new URLSearchParams(search) : search;
  for (const key of [param.key, ...(param.aliases ?? [])]) {
    const raw = sp.get(key);
    if (raw == null) continue;
    if (param.presence === 'any' || raw !== '') return raw;
  }
  return null;
}

/** Whether the link names this parameter at all (even with a value it can't use). */
export function urlParamPresent(search: string | URLSearchParams, param: AnyUrlParam): boolean {
  return rawValue(search, param) != null;
}

/** The link's value for a parameter; undefined when absent or unusable. */
export function readUrlParam<T>(search: string | URLSearchParams, param: UrlParam<T>): T | undefined {
  const raw = rawValue(search, param);
  return raw == null ? undefined : param.parse(raw);
}

/** The URL update for a value: its key set, or removed when the value is the default. */
export function urlParamUpdate<T>(param: UrlParam<T>, value: T | null | undefined): Record<string, string | null> {
  const old = param.dropAliases ? Object.fromEntries((param.aliases ?? []).map(a => [a, null])) : {};
  return { ...old, [param.key]: value == null ? null : param.serialize(value) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ParamTable = Record<string, UrlParam<any>>;
type ParamValue<P> = P extends UrlParam<infer T> ? T : never;
export type LinkValues<Table extends ParamTable> = { [K in keyof Table]: ParamValue<Table[K]> | undefined };
export type LinkUpdate<Table extends ParamTable> = { [K in keyof Table]?: ParamValue<Table[K]> | null };

/** Every parameter of a view's table read from a link; each undefined when absent or unusable. */
export function readLink<Table extends ParamTable>(search: string | URLSearchParams, table: Table): LinkValues<Table> {
  const sp = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out = {} as LinkValues<Table>;
  for (const name of Object.keys(table) as (keyof Table)[]) out[name] = readUrlParam(sp, table[name]) as LinkValues<Table>[typeof name];
  return out;
}

/** The URL update for the given values of a view's table; a value given as null or at its default is removed. */
export function linkUpdate<Table extends ParamTable>(table: Table, values: LinkUpdate<Table>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const name of Object.keys(values) as (keyof Table)[]) Object.assign(out, urlParamUpdate(table[name], values[name]));
  return out;
}

/** The current page's link (empty outside a browser). */
export function currentSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}
