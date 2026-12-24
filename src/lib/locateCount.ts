/**
 * CIV-6334 (Ryan, 2026-12-16: "Should we track how many people use it", of the map's "Go to my location" button): one
 * event per press, saying only what the browser did. Never a position, city or distance: the event carries its name and
 * nothing else (guard locateCount-6334). Internal sessions are left out by trackEvent itself. On since the privacy policy
 * names the count (FEATURES.locateCount; Ryan, 2026-12-20).
 */
import { FEATURES } from '../../shared/rules/flags';
import { trackEvent } from './analytics';
import type { AnalyticsEvent } from './analyticsEvents';

/** What the browser did with a press: gave a position, was refused permission, or could not place the device. */
export type LocateResult = 'allowed' | 'refused' | 'failed';

export const LOCATE_EVENTS: Record<LocateResult, AnalyticsEvent> = {
  allowed: 'location_allowed',
  refused: 'location_refused',
  failed: 'location_failed',
};

export function trackLocate(result: LocateResult, enabled: boolean = FEATURES.locateCount): void {
  if (!enabled) return;
  trackEvent(LOCATE_EVENTS[result]);
}
