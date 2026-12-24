/**
 * CIV-6334: a "Go to my location" press sends one event saying only what the browser did (allowed, refused, failed),
 * never a position, city or distance, and nothing while the switch is off.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.fn();
vi.mock('../analytics', () => ({ trackEvent: (...args: unknown[]) => trackEvent(...args) }));

const { LOCATE_EVENTS, trackLocate } = await import('../locateCount');
const { ANALYTICS_EVENTS } = await import('../analyticsEvents');
const { FEATURES } = await import('../../../shared/rules/flags');

describe('the location press count (CIV-6334)', () => {
  beforeEach(() => trackEvent.mockClear());
  it('sends one event per press with its name and nothing else', () => {
    for (const result of ['allowed', 'refused', 'failed'] as const) {
      trackEvent.mockClear();
      trackLocate(result, true);
      expect(trackEvent).toHaveBeenCalledTimes(1);
      expect(trackEvent.mock.calls[0]).toEqual([LOCATE_EVENTS[result]]);
    }
  });
  it('names only listed events, one per result', () => {
    expect(Object.values(LOCATE_EVENTS).sort()).toEqual(['location_allowed', 'location_failed', 'location_refused']);
    for (const name of Object.values(LOCATE_EVENTS)) expect(ANALYTICS_EVENTS).toContain(name);
  });
  it('sends nothing while the switch is off; it is on, as the privacy policy names the count', async () => {
    trackLocate('allowed', false);
    expect(trackEvent).not.toHaveBeenCalled();
    expect(FEATURES.locateCount).toBe(true);
    const policy = readFileSync(join(import.meta.dirname, '../../../docs/legal/PRIVACY.md'), 'utf8');
    expect(policy).toContain('Our visit counters do count each press of the button');
  });
  it('the button passes only a result word: no coordinates, city or distance reach the count', () => {
    const src = (p: string) => readFileSync(join(import.meta.dirname, p), 'utf8');
    const calls = [...src('../../components/Interval/map/locateUser.ts').matchAll(/trackLocate\(([^)]*)\)/g)].map(m => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) expect(args).toMatch(/^'(allowed|refused|failed)'$/);
    const count = src('../locateCount.ts');
    expect([...count.matchAll(/trackEvent\(([^)]*)\)/g)].map(m => m[1])).toEqual(['LOCATE_EVENTS[result]']);
  });
});
