/**
 * CIV-3836 (Ryan, 2026-12-03: "I see - then sure, Sentry"): when a visitor's browser hits an error, Sentry's free plan
 * tells us. Errors only: no personal data, no session replay, no performance tracing, no breadcrumbs, and every
 * address goes without its query string. The DSN comes from VITE_SENTRY_DSN; without it (dev, preview, tests) the SDK
 * is never fetched. Sentry's own global handlers catch window errors and unhandled rejections; ErrorBoundary reports
 * what it catches through reportError, so there is one catcher per kind of error.
 * CIV-4934: the SDK is fetched after the page loads; until then window errors and unhandled rejections are held here
 * from the first moment and sent once it arrives, so start-up errors are still reported.
 */
import type { ErrorEvent as SentryEvent } from '@sentry/browser';
import { runAfterLoad } from './afterLoad';

type Sentry = typeof import('./sentryClient');

/** At most this many errors wait for the SDK to arrive; the rest are dropped rather than held in memory. */
const QUEUE_LIMIT = 10;

export function errorReportsDsn(): string | undefined {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  return dsn && dsn.trim() ? dsn.trim() : undefined;
}

export function shouldLoadErrorReports(prod: boolean = import.meta.env.PROD, dsn: string | undefined = errorReportsDsn()): boolean {
  return prod && !!dsn;
}

/** The address without its query string or hash: the map writes positions and filters there. */
export function withoutQuery(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url.split(/[?#]/)[0];
  }
}

/** Sentry's beforeSend: strip query strings from the page address and the referring page, and drop anything personal. */
export function scrubEvent(event: SentryEvent): SentryEvent {
  if (event.request) {
    const { url, headers } = event.request;
    event.request = {
      ...(url ? { url: withoutQuery(url) } : {}),
      ...(headers?.['User-Agent'] ? { headers: { 'User-Agent': headers['User-Agent'] } } : {}),
    };
  }
  delete event.user;
  delete event.breadcrumbs;
  return event;
}

let sentry: Sentry | null = null;
let loading = false;
const queue: { error: unknown; view?: string; load?: LoadStage }[] = [];

function hold(error: unknown, view?: string, load?: LoadStage) {
  if (queue.length < QUEUE_LIMIT) queue.push({ error, view, load });
}

/** Before the SDK arrives: hold window errors and unhandled rejections; Sentry's own handlers take over after. */
function onEarlyError(e: Event) {
  const { error, message } = e as ErrorEvent;
  hold(error ?? message);
}
function onEarlyRejection(e: Event) {
  hold((e as PromiseRejectionEvent).reason);
}
function stopHolding() {
  window.removeEventListener('error', onEarlyError);
  window.removeEventListener('unhandledrejection', onEarlyRejection);
}

export function loadErrorReports(): void {
  const dsn = errorReportsDsn();
  if (loading || sentry || typeof window === 'undefined' || !shouldLoadErrorReports(import.meta.env.PROD, dsn)) return;
  loading = true;
  window.addEventListener('error', onEarlyError);
  window.addEventListener('unhandledrejection', onEarlyRejection);
  runAfterLoad(() => {
    import('./sentryClient')
      // Named here, not read off the module later, so the unused-exports check (knip) sees both used.
      .then(({ init, captureException }) => {
        init({
          dsn,
          // No personal data: no user fields, cookies, bodies or query strings; of the headers, only the browser type.
          dataCollection: { userInfo: false, cookies: false, httpHeaders: { allow: ['User-Agent'] }, httpBodies: [], urlQueryParams: false },
          // Errors only: the default set minus breadcrumbs (clicks, console and fetch addresses); no tracing or replay integrations.
          integrations: defaults => defaults.filter(i => i.name !== 'Breadcrumbs'),
          maxBreadcrumbs: 0,
          beforeSend: scrubEvent,
        });
        stopHolding();
        sentry = { init, captureException };
        for (const item of queue.splice(0)) send(item.error, item.view, item.load);
      })
      .catch(() => { loading = false; stopHolding(); queue.length = 0; });
  });
}

function send(error: unknown, view?: string, load?: LoadStage) {
  const tags = { ...(view ? { view } : {}), ...(load ? { load } : {}) };
  sentry?.captureException(error, Object.keys(tags).length ? { tags } : undefined);
}

/** ErrorBoundary's report: what broke and which view it was in. A no-op where error reports are off. */
export function reportError(error: unknown, view?: string): void {
  if (sentry) { send(error, view); return; }
  if (loading) hold(error, view);
}

/** CIV-5466: the stages a page's data loads in, each counted on its own (Strategy's logging review, CIV-5454 item 9). */
export type LoadStage = 'index' | 'data' | 'tiles';
const loadFailuresSent = new Set<LoadStage>();

/**
 * A data load the visitor saw fail (the agency list, an agency's route file, or map tiles after their retries): one tagged
 * report per stage per visit, so Sentry counts broken maps by stage without one bad tile flooding it. A no-op where error
 * reports are off. Only the stage and the view go with it, never an address or what was asked for.
 */
export function reportLoadFailure(stage: LoadStage, view?: string): void {
  if (loadFailuresSent.has(stage)) return;
  loadFailuresSent.add(stage);
  const error = new Error(`Atlas ${stage} load failed`);
  error.name = 'LoadFailure';
  if (sentry) { send(error, view, stage); return; }
  if (loading) hold(error, view, stage);
}

/** Tests only. */
export function resetErrorReports(): void {
  loadFailuresSent.clear();
  if (typeof window !== 'undefined') stopHolding();
  sentry = null;
  loading = false;
  queue.length = 0;
}
