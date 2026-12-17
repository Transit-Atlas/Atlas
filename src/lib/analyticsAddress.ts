/**
 * CIV-6328: the one place an address is cleaned before any visit counter gets it (Google Analytics, Umami, Vercel Analytics,
 * Speed Insights). Only the settings listed here go, each with a value of the kind it takes; everything else is left out, so
 * a new setting sends nothing until it is added here. The address bar and shared links are never changed.
 */
import { AREA_PARAM } from '../../shared/areaIndex';
import { AGENCY_CARD_PARAM } from '../../shared/rules/paths';
import {
  AGENCIES_PARAM, APP_URL, BUSTANG_WITHIN_PARAM, COMPARE_DAY_PARAM, COMPARE_HEADWAY_PARAM, COMPARE_PERIOD_PARAM, FREQUENT_URL, FULL_DAY_DIRECTION_PARAM,
  FULL_DAY_OPEN_PARAM, HIDE_AGENCIES_PARAM, HISTORY_AGENCY_PARAM, HISTORY_ROUTE_MODE_PARAM, HISTORY_ROUTE_PARAM, HISTORY_ROUTE_QUERY_PARAM,
  HISTORY_VIEW_URL, HISTORY_YEAR_PARAM, LIVE_AGENCY_URL, LIVE_MAP_URL, LIVE_ROUTE_URL, MAP_URL, MODES_PARAM, NIGHT_URL, ROUTE_CHOOSER_PARAM, STOP_BACK_PARAM,
  HISTORY_REGION_PARAM,
} from '../../shared/urlSchema';

type Fits = (value: string) => boolean;
const matches = (re: RegExp): Fits => value => re.test(value);
/** One of the setting's own values, as the page reads it. */
const parsed = (...params: { parse: (raw: string) => unknown }[]): Fits => value => params.some(p => p.parse(value) !== undefined);
const number = matches(/^-?\d{1,6}(\.\d{1,6})?$/);
const word = matches(/^[\w.:-]{1,40}$/);
const slugs = matches(/^[a-z0-9-]+([.,][a-z0-9-]+)*$/);
/** agency::route or agency::stop, as a map or list click writes it. */
const picked = matches(/^([a-z]+:)?[a-z0-9-]+(::[^?&=]{1,120})?$/);
/** The campaign tags of Atlas's own links (shareTags, the MCP's answers). */
const tag = matches(/^[\w.-]{1,60}$/);

const SENT: ReadonlyMap<string, Fits> = new Map<string, Fits>([
  [AGENCY_CARD_PARAM, slugs], [HISTORY_AGENCY_PARAM, slugs], [AREA_PARAM, slugs], [AGENCIES_PARAM, slugs], [HIDE_AGENCIES_PARAM, slugs],
  [MAP_URL.zoom.key, number],
  [MAP_URL.route.key, picked], [MAP_URL.stop.key, picked], [MAP_URL.onDemand.key, picked], [STOP_BACK_PARAM, picked],
  [LIVE_MAP_URL.dir.key, number],
  [HISTORY_ROUTE_MODE_PARAM, word], [FULL_DAY_OPEN_PARAM, number],
  [LIVE_ROUTE_URL.view.key, parsed(LIVE_ROUTE_URL.view, LIVE_MAP_URL.details)],
  [MAP_URL.day.key, parsed(MAP_URL.day, LIVE_ROUTE_URL.day)], [HISTORY_VIEW_URL.day.key, parsed(HISTORY_VIEW_URL.day)], [COMPARE_DAY_PARAM, parsed(MAP_URL.day)],
  [FREQUENT_URL.days.key, parsed(FREQUENT_URL.days)], [HISTORY_YEAR_PARAM, number],
  [MAP_URL.period.key, parsed(MAP_URL.period)], [COMPARE_PERIOD_PARAM, parsed(MAP_URL.period)], ...(LIVE_ROUTE_URL.band.aliases ?? []).map(k => [k, parsed(LIVE_ROUTE_URL.band)] as [string, Fits]),
  [FREQUENT_URL.window.key, parsed(FREQUENT_URL.window)],
  [MAP_URL.headway.key, parsed(MAP_URL.headway)], [COMPARE_HEADWAY_PARAM, parsed(MAP_URL.headway)],
  [MAP_URL.hideSpan.key, number], [MAP_URL.hideLimited.key, number], [MODES_PARAM, word], [APP_URL.hideLowQuality.key, number],
  [FREQUENT_URL.frequency.key, number], [NIGHT_URL.frequency.key, number], [BUSTANG_WITHIN_PARAM, number], [LIVE_AGENCY_URL.sort.key, parsed(LIVE_AGENCY_URL.sort)],
  ['utm_source', tag], ['utm_medium', tag], ['utm_campaign', tag],
]);

/**
 * Link settings that are never sent: History's route search is typed by the visitor, a map position can be where they are
 * (#1519), and the rest can hold any text. A test checks every setting in urlSchema's URL_PARAM_ORDER is sent or listed here.
 */
export const NEVER_SENT: readonly string[] = [
  HISTORY_ROUTE_QUERY_PARAM, MAP_URL.lat.key, MAP_URL.lon.key, HISTORY_ROUTE_PARAM, HISTORY_REGION_PARAM, ROUTE_CHOOSER_PARAM, MAP_URL.highlight.key,
  LIVE_MAP_URL.vehicle.key, LIVE_MAP_URL.group.key, LIVE_MAP_URL.stretch.key, FULL_DAY_DIRECTION_PARAM, APP_URL.forceSlowConnection.key,
];

/** Whether a setting can go to a visit counter at all. */
export const sentToAnalytics = (key: string): boolean => SENT.has(key);

/** Whether a setting is sent with this value. */
function fits(key: string, value: string): boolean {
  const rule = SENT.get(key);
  return typeof rule === 'function' && rule(value);
}

/** An Atlas address as the visit counters get it. A relative one stays relative; one that can't be read becomes ''. */
export function analyticsAddress(href: string): string {
  let u: URL;
  const relative = href.startsWith('/') && !href.startsWith('//');
  try {
    u = relative ? new URL(href, 'https://atlas.invalid') : new URL(href);
  } catch {
    return '';
  }
  const kept = new URLSearchParams([...u.searchParams].filter(([key, value]) => fits(key, value)));
  const search = kept.size ? `?${kept}` : '';
  // A page's own section (#frequency); anything else after # is left out.
  const hash = /^#[\w-]{1,60}$/.test(u.hash) ? u.hash : '';
  return `${relative ? '' : u.origin}${u.pathname}${search}${hash}`;
}

/** The page before this one: an Atlas page as analyticsAddress gives it, another site without anything after its path. */
export function analyticsReferrer(href: string, origin: string = window.location.origin): string {
  if (!href) return href;
  if (href.startsWith('/') && !href.startsWith('//')) return analyticsAddress(href);
  try {
    const u = new URL(href);
    return u.origin === origin ? analyticsAddress(href) : `${u.origin}${u.pathname}`;
  } catch {
    return '';
  }
}
