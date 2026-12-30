/**
 * Local only (CIV-2068): the internal Analytics page's figures, from the Google Analytics 4 Data API. Signs in as a
 * read-only service account whose key file is on this Mac (~/Developer/Credentials/Google Analytics read-only for
 * Atlas.json) and reads the property named in ~/Developer/Credentials/Google Analytics read-only for Atlas.env
 * (GA4_PROPERTY_ID; the GA4_KEY_FILE and GA4_PROPERTY_ID environment variables win). Reads only (the analytics.readonly
 * scope). Without the key or the property it answers `available: false`. The key never leaves this process.
 */
import { isLocalRequest } from './localOnly.js';
import { createSign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyticsFailureReason, ANALYTICS_ACTION_ROWS, ANALYTICS_FRESH_HOURS, ANALYTICS_RANGES, ANALYTICS_REGION_ROWS, ENGAGED_EVENTS, GA_AUTOMATIC_EVENTS, ANALYTICS_TOP_ROWS, TILE_MAP_COUNTRIES, type AnalyticsDay, type AnalyticsResponse, type AnalyticsRow, type AnalyticsToday, type AnalyticsTotals, type AnalyticsWindow } from '../shared/analyticsReport.js';
import { SITE_URL } from '../shared/rules/paths.js';
import { ANALYTICS_FILTER_ROWS, FILTER_CHANGED_EVENT, FILTER_NAME_DIMENSION, FILTER_VALUE_DIMENSION } from '../shared/analyticsFilters.js';

const CREDENTIALS = join(homedir(), 'Developer/Credentials');
const KEY_FILE = join(CREDENTIALS, 'Google Analytics read-only for Atlas.json');
const PROPERTY_FILE = join(CREDENTIALS, 'Google Analytics read-only for Atlas.env');
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** CIV-5980: the last good answer, kept outside git so every worktree's local API shares it (GA4_CACHE_FILE wins). */
const cacheFile = () => process.env.GA4_CACHE_FILE ?? join(homedir(), 'Library/Caches/Atlas/google-analytics.json');

function json(body: AnalyticsResponse, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export interface ServiceAccount { client_email: string; private_key: string }

function serviceAccount(): ServiceAccount | null {
  const file = process.env.GA4_KEY_FILE ?? KEY_FILE;
  if (!existsSync(file)) return null;
  try {
    const k = JSON.parse(readFileSync(file, 'utf8')) as Partial<ServiceAccount>;
    return k.client_email && k.private_key ? { client_email: k.client_email, private_key: k.private_key } : null;
  } catch { return null; }
}

function propertyId(): string | null {
  const fromFile = () => (existsSync(PROPERTY_FILE) ? readFileSync(PROPERTY_FILE, 'utf8').match(/^\s*(?:export\s+)?GA4_PROPERTY_ID\s*=\s*['"]?(\d+)/m)?.[1] : undefined);
  const id = process.env.GA4_PROPERTY_ID ?? fromFile() ?? null; // set but blank: none, and the file isn't read (src/test/noRealStorage.ts)
  return id && /^\d+$/.test(id) ? id : null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** A service-account access token (OAuth 2.0 JWT bearer grant), kept until a minute before it expires. */
let cached: { token: string; until: number } | null = null;
async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.until > now) return cached.token;
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(sa.private_key);
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(signature)}` }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const t = await res.json() as { access_token: string; expires_in: number };
  cached = { token: t.access_token, until: now + t.expires_in - 60 };
  return t.access_token;
}

interface GaReport { rows?: { dimensionValues?: { value: string }[]; metricValues: { value: string }[] }[] }

/**
 * CIV-6011: beta shares the public site's Google Analytics property, so every report counts the public site's host only
 * (its own filter, if any, still applies).
 */
export function publicSiteOnly(request: object): object {
  const host = { filter: { fieldName: 'hostName', stringFilter: { value: new URL(SITE_URL).hostname } } };
  const own = (request as { dimensionFilter?: unknown }).dimensionFilter;
  return { ...request, dimensionFilter: own ? { andGroup: { expressions: [host, own] } } : host };
}

/**
 * The five reports for one window (batchRunReports' limit): totals for the window and the one before it, top pages by
 * views, countries by visitors, sources by visits, and visitors per day.
 */
export function windowRequests(days: number) {
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }];
  const withPrevious = [...dateRanges, { startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }];
  const top = (dimension: string, metric: string) => ({ dateRanges, dimensions: [{ name: dimension }], metrics: [{ name: metric }], orderBys: [{ metric: { metricName: metric }, desc: true }], limit: ANALYTICS_TOP_ROWS });
  return [
    { dateRanges: withPrevious, metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'averageSessionDuration' }] },
    top('pagePath', 'screenPageViews'),
    top('country', 'activeUsers'),
    top('sessionSource', 'sessions'),
    { dateRanges, dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }] },
  ];
}

/**
 * The second batch for one window (the first holds batchRunReports' five): visitors by state or province in the US and
 * Canada (the tile map), new against returning visitors, Atlas's own events, top cities, and which filters were changed
 * to what (CIV-5784).
 */
export function moreRequests(days: number) {
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }];
  const byUsers = { metrics: [{ name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }] };
  return [
    { dateRanges, dimensions: [{ name: 'region' }], ...byUsers, limit: ANALYTICS_REGION_ROWS,
      dimensionFilter: { filter: { fieldName: 'country', inListFilter: { values: [...TILE_MAP_COUNTRIES] } } } },
    { dateRanges, dimensions: [{ name: 'newVsReturning' }], metrics: [{ name: 'activeUsers' }] },
    { dateRanges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: ANALYTICS_ACTION_ROWS,
      dimensionFilter: { notExpression: { filter: { fieldName: 'eventName', inListFilter: { values: [...GA_AUTOMATIC_EVENTS] } } } } },
    { dateRanges, dimensions: [{ name: 'city' }], ...byUsers, limit: ANALYTICS_TOP_ROWS,
      dimensionFilter: { notExpression: { filter: { fieldName: 'city', stringFilter: { value: '(not set)' } } } } },
    { dateRanges, dimensions: [{ name: FILTER_NAME_DIMENSION }, { name: FILTER_VALUE_DIMENSION }], metrics: [{ name: 'eventCount' }], orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: ANALYTICS_FILTER_ROWS,
      dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: FILTER_CHANGED_EVENT } } } },
  ];
}

/**
 * CIV-5781: the third batch: visits with an engaged event (ENGAGED_EVENTS), in the window and the one before it. GA counts a
 * session once however many of the events it holds.
 */
export function engagedRequests(days: number) {
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }, { startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }];
  return [
    { dateRanges, metrics: [{ name: 'sessions' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: [...ENGAGED_EVENTS] } } } },
    // CIV-5783: visitors per day split into new and returning (GA's newVsReturning), for the Visitors chart test.
    { dateRanges: [dateRanges[0]], dimensions: [{ name: 'date' }, { name: 'newVsReturning' }], metrics: [{ name: 'activeUsers' }] },
  ];
}

/**
 * CIV-5783: each day's new and returning visitors added to the daily list. GA counts a visitor once a day in each group;
 * its "(not set)" visitors are in neither, so new + returning can come out under a day's visitors.
 */
export function withNewAndReturning(daily: AnalyticsDay[], report: GaReport | undefined): AnalyticsDay[] {
  const by = new Map<string, { new: number; returning: number }>();
  for (const r of report?.rows ?? []) {
    const date = r.dimensionValues?.[0]?.value ?? '', kind = r.dimensionValues?.[1]?.value;
    if (kind !== 'new' && kind !== 'returning') continue;
    const d = by.get(date) ?? { new: 0, returning: 0 };
    d[kind] += num(r.metricValues[0]?.value);
    by.set(date, d);
  }
  if (!by.size) return daily;
  return daily.map(d => ({ ...d, newVisitors: by.get(d.date)?.new ?? 0, returning: by.get(d.date)?.returning ?? 0 }));
}

const num = (v: string | undefined) => Number(v ?? 0) || 0;
const rowsOf = (r: GaReport | undefined): AnalyticsRow[] => (r?.rows ?? []).map(x => ({ name: x.dimensionValues?.[0]?.value ?? '', value: num(x.metricValues[0]?.value) }));

/** With two date ranges GA adds a dateRange dimension ("date_range_0", "date_range_1") and doesn't promise the order. */
function rangeRow(report: GaReport | undefined, range: 'date_range_0' | 'date_range_1') {
  const rows = report?.rows ?? [];
  return rows.find(r => r.dimensionValues?.[0]?.value === range) ?? (range === 'date_range_0' && !rows[0]?.dimensionValues ? rows[0] : undefined);
}
function totalsFor(report: GaReport | undefined, range: 'date_range_0' | 'date_range_1'): AnalyticsTotals {
  const t = rangeRow(report, range)?.metricValues ?? [];
  return { visits: num(t[0]?.value), visitors: num(t[1]?.value), pageViews: num(t[2]?.value), visitSeconds: num(t[3]?.value) };
}

const ymdToMs = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
const msToYmd = (ms: number) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');

/** Visitors per day, oldest first; GA leaves out a day with no visits, so a gap between two days is filled with 0. */
export function dailyOf(report: GaReport | undefined): AnalyticsDay[] {
  const got = new Map((report?.rows ?? []).map(r => [r.dimensionValues?.[0]?.value ?? '', num(r.metricValues[0]?.value)] as const));
  const dates = [...got.keys()].filter(d => /^\d{8}$/.test(d)).sort();
  if (!dates.length) return [];
  const out: AnalyticsDay[] = [];
  for (let ms = ymdToMs(dates[0]); ms <= ymdToMs(dates[dates.length - 1]); ms += 86_400_000) {
    const date = msToYmd(ms);
    out.push({ date, visitors: got.get(date) ?? 0 });
  }
  return out;
}

/** One window's figures from the three batchRunReports answers (reports in windowRequests', moreRequests' and engagedRequests' order). */
export function readWindow(days: (typeof ANALYTICS_RANGES)[number], reports: GaReport[], more: GaReport[] = [], engaged: GaReport[] = []): AnalyticsWindow {
  return {
    days,
    totals: totalsFor(reports[0], 'date_range_0'),
    previous: totalsFor(reports[0], 'date_range_1'),
    pages: rowsOf(reports[1]),
    countries: rowsOf(reports[2]),
    sources: rowsOf(reports[3]),
    daily: withNewAndReturning(dailyOf(reports[4]), engaged[1]),
    regions: rowsOf(more[0]),
    returning: rowsOf(more[1]).find(r => r.name === 'returning')?.value ?? 0,
    actions: rowsOf(more[2]),
    cities: rowsOf(more[3]),
    filters: (more[4]?.rows ?? []).map(x => ({ filter: x.dimensionValues?.[0]?.value ?? '', value: x.dimensionValues?.[1]?.value ?? '', count: num(x.metricValues[0]?.value) }))
      .filter(r => r.filter && r.filter !== '(not set)'),
    engaged: { now: num(rangeRow(engaged[0], 'date_range_0')?.metricValues[0]?.value), previous: num(rangeRow(engaged[0], 'date_range_1')?.metricValues[0]?.value) },
  };
}

type GoodRead = { windows: AnalyticsWindow[]; today?: AnalyticsToday; asOf: string };

function readCache(): GoodRead | null {
  try {
    const c = JSON.parse(readFileSync(cacheFile(), 'utf8')) as Partial<GoodRead>;
    return Array.isArray(c.windows) && typeof c.asOf === 'string' && !Number.isNaN(Date.parse(c.asOf)) ? { windows: c.windows, ...(c.today ? { today: c.today } : {}), asOf: c.asOf } : null;
  } catch {
    return null;
  }
}

function writeCache(read: GoodRead): void {
  try {
    const file = cacheFile();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(read));
    renameSync(`${file}.tmp`, file);
  } catch (error) {
    console.error(`[analytics] could not keep the figures: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** CIV-6372: today's visitors so far, the same property and filters as the windows, today only. */
export const TODAY_REQUESTS = [{ dateRanges: [{ startDate: 'today', endDate: 'today' }], metrics: [{ name: 'activeUsers' }] }];
export const readToday = (reports: GaReport[]): AnalyticsToday => ({ visitors: num(reports[0]?.rows?.[0]?.metricValues[0]?.value) });

/** One read of every window from Google, one batch at a time (GA limits how many run at once), then today so far. */
async function readGoogle(sa: ServiceAccount, property: string): Promise<Omit<GoodRead, 'asOf'>> {
  const token = await accessToken(sa);
  const batch = async (all: object[]) => {
    const requests = all.map(publicSiteOnly);
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`report ${res.status}`);
    return ((await res.json()) as { reports: GaReport[] }).reports;
  };
  const windows: AnalyticsWindow[] = [];
  for (const days of ANALYTICS_RANGES) {
    const reports = await batch(windowRequests(days));
    const more = await batch(moreRequests(days));
    const engaged = await batch(engagedRequests(days));
    windows.push(readWindow(days, reports, more, engaged));
  }
  return { windows, today: readToday(await batch(TODAY_REQUESTS)) };
}

/**
 * CIV-5980: Google is read at most once in ANALYTICS_FRESH_HOURS, and loads that arrive while a read runs share it. A failed
 * read answers with the last good figures and their time; only with none kept does the page get the error.
 */
let inFlight: Promise<AnalyticsResponse> | null = null;
let lastFailure: { at: number; reason: string } | null = null;
const FAILURE_PAUSE_MS = 15 * 60_000;

export async function answer(sa: ServiceAccount, property: string, now = Date.now()): Promise<AnalyticsResponse> {
  const kept = readCache();
  if (kept && now - Date.parse(kept.asOf) < ANALYTICS_FRESH_HOURS * 3_600_000) return { available: true, ...kept };
  // A refusal is not retried on every load for a while: retrying is what keeps the quota used up.
  if (lastFailure && now - lastFailure.at < FAILURE_PAUSE_MS) {
    return kept ? { available: true, ...kept, staleBecause: lastFailure.reason } : { available: false, reason: lastFailure.reason };
  }
  inFlight ??= (async (): Promise<AnalyticsResponse> => {
    try {
      const read: GoodRead = { ...(await readGoogle(sa, property)), asOf: new Date(now).toISOString() };
      writeCache(read);
      lastFailure = null;
      return { available: true, ...read };
    } catch (error) {
      // CIV-4931: the cause goes to the server log (the error's message only, never the key) and, in a few words, to the page.
      console.error(`[analytics] Google Analytics read failed: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
      const reason = analyticsFailureReason(error);
      lastFailure = { at: now, reason };
      return kept ? { available: true, ...kept, staleBecause: reason } : { available: false, reason };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Tests only: forget the paused failure. */
export function resetAnalyticsState(): void {
  lastFailure = null;
  inFlight = null;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (!isLocalRequest(request.headers)) return json({ available: false }, 403);
    const sa = serviceAccount(), property = propertyId();
    if (!sa || !property) return json({ available: false });
    return json(await answer(sa, property));
  },
};
