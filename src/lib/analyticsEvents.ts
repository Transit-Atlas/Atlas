/**
 * CIV-5693: every event name Atlas sends (Google Analytics, and Umami for every visitor). trackEvent takes only these,
 * and analyticsEvents-5693.test.ts checks every name trackEvent is called with in src/ is listed here.
 */
export const ANALYTICS_EVENTS = [
  'app_opened',
  'agency_selected',
  'route_selected',
  'stop_selected',
  'route_open',
  'filter_changed',
  'search_submitted',
  'map_exported',
  'outbound_click',
  'feedback_opened',
  'contact_opened',
  'report_issue_opened',
  // CIV-6334: one per press of "Go to my location", by what the browser did; never a position (src/lib/locateCount.ts).
  'location_allowed',
  'location_refused',
  'location_failed',
  'page_view',
] as const;

export type AnalyticsEvent = typeof ANALYTICS_EVENTS[number];
