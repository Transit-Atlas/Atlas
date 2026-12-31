import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { answer, resetAnalyticsState, type ServiceAccount } from '../analytics';
import { analyticsAsOfLine, ANALYTICS_FRESH_HOURS } from '../../shared/analyticsReport';

// CIV-5980: every page load read Google Analytics afresh (6 batches, 24 reports) and used up its quota (429). Google is now
// read at most once in ANALYTICS_FRESH_HOURS, and a refusal shows the last good figures with their time.
const SA: ServiceAccount = { client_email: 'x@example.com', private_key: 'not-a-real-key' }; // signing fails: a failed read
const HOUR = 3_600_000;
const kept = (asOf: string) => ({ windows: [{ days: 28 }], asOf });

describe('Analytics keeps its figures (CIV-5980)', () => {
  let file: string;
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    file = join(mkdtempSync(join(tmpdir(), 'ga4-cache-')), 'ga.json');
    process.env.GA4_CACHE_FILE = file;
    resetAnalyticsState();
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    log.mockRestore();
    vi.restoreAllMocks();
  });

  it('answers from the kept figures without asking Google while they are fresh', async () => {
    const asOf = '2026-12-15T12:00:00.000Z';
    writeFileSync(file, JSON.stringify(kept(asOf)));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const now = Date.parse(asOf) + (ANALYTICS_FRESH_HOURS * HOUR) - 1;
    for (let i = 0; i < 20; i++) expect(await answer(SA, '123', now)).toEqual({ available: true, ...kept(asOf) });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('a refused read shows the last good figures and their time, not an error', async () => {
    const asOf = '2026-12-15T06:00:00.000Z';
    writeFileSync(file, JSON.stringify(kept(asOf)));
    const r = await answer(SA, '123', Date.parse(asOf) + 7 * HOUR);
    expect(r).toMatchObject({ available: true, asOf, windows: [{ days: 28 }] });
    expect(r.available && r.staleBecause).toBeTruthy();
    expect(JSON.parse(readFileSync(file, 'utf8')).asOf).toBe(asOf); // a failure never overwrites the good figures
  });

  it('after a refusal, loads in the next 15 minutes do not ask Google again', async () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z');
    const first = await answer(SA, '123', now);
    expect(first).toMatchObject({ available: false });
    for (let i = 0; i < 10; i++) expect(await answer(SA, '123', now + i * 60_000)).toEqual(first);
    expect(log).toHaveBeenCalledTimes(1);
    await answer(SA, '123', now + 16 * 60_000);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('loads that arrive together share one read', async () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z');
    await Promise.all(Array.from({ length: 8 }, () => answer(SA, '123', now)));
    expect(log).toHaveBeenCalledTimes(1);
    expect(existsSync(file)).toBe(false);
  });

  it('the page says when the figures were read, and why they are older', () => {
    // CIV-7917: the line names the year once it has passed, so the clock is held in the same year as the figures.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 12) });
    onTestFinished(() => { vi.useRealTimers(); });
    const asOf = new Date(2026, 11, 15, 9, 5).toISOString();
    // CIV-6102: the fresh line is the shared "Updated …" words, shown in the side menu.
    expect(analyticsAsOfLine(asOf)).toBe('Figures as of Dec 15, 9:05 AM.');
    expect(analyticsAsOfLine(undefined)).toBe('Figures as of: time not recorded.');
    expect(analyticsAsOfLine(asOf, 'Google Analytics answered with an error (429)'))
      .toBe('Showing figures from Dec 15, 9:05 AM: the latest read failed (Google Analytics answered with an error (429)).');
  });
});
