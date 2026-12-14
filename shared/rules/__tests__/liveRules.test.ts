import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_ARCHIVE_BUCKET_BY_SLUG, LIVE_MIN_EVIDENCE_DAYS, LIVE_MIN_GOOD_DAYS, LIVE_MIN_HEALTHY_DAYS_PER_WEEK, LIVE_MIN_SAME_TYPE_DAYS, LIVE_MIN_SAMPLE, LIVE_MIN_SPREAD_DAYS, LIVE_POLL_SEC, LIVE_POSITIONS_ONLY_SLUGS, LIVE_STUDIO_MIN_RECORDED_DAYS, LIVE_WINDOW_DAYS, livePaceSec, MUNI_511_REQUESTS_PER_HOUR_CAP, MUNI_FAST, MUNI_SETTING, MUNI_WITHIN_DEFAULT_CAP, muniRequestsPerHour } from '../live';

// Rules move 2: Live's thresholds live in shared/rules/live.ts. Values pinned as they were before the move.
describe("Live's thresholds (shared/rules/live.ts)", () => {
  it('keeps the values', () => {
    expect([LIVE_MIN_SAMPLE, LIVE_POLL_SEC, DEFAULT_LIVE_ARCHIVE_BUCKET]).toEqual([30, 15, 'atlas-live']);
  });

  // CIV-1812 item 9: five minimum-day rules, each named for its meaning, values unchanged.
  it('keeps each minimum-day rule under its own name', () => {
    expect({ LIVE_MIN_GOOD_DAYS, LIVE_MIN_SPREAD_DAYS, LIVE_MIN_HEALTHY_DAYS_PER_WEEK, LIVE_MIN_SAME_TYPE_DAYS, LIVE_MIN_EVIDENCE_DAYS })
      .toEqual({ LIVE_MIN_GOOD_DAYS: 3, LIVE_MIN_SPREAD_DAYS: 3, LIVE_MIN_HEALTHY_DAYS_PER_WEEK: 4, LIVE_MIN_SAME_TYPE_DAYS: 1, LIVE_MIN_EVIDENCE_DAYS: 5 });
  });

  // CIV-1828: Studio's Live page lists an agency after 7 days of recordings (Ryan).
  it("keeps Studio's Live minimum at 7 days", () => {
    expect(LIVE_STUDIO_MIN_RECORDED_DAYS).toBe(7);
  });

  // docs/product/decisions/rules-live.md "Rolling 7 days only": the window every Live figure covers.
  it('keeps the rolling window at 7 days', () => {
    expect(LIVE_WINDOW_DAYS).toBe(7);
    // live-analyze.sh's default is a shell copy; it must match.
    const sh = readFileSync(join(import.meta.dirname, '..', '..', '..', 'scripts', 'live', 'live-analyze.sh'), 'utf8');
    expect(/^DAYS=(\d+)$/m.exec(sh)?.[1]).toBe(String(LIVE_WINDOW_DAYS));
  });

  // CIV-2186, CIV-5248: no shell copy of the TTC route list is left; the weekly run analyses every route (LIVE_ANALYSE_ALL_ROUTES).
  it('keeps no copy of the TTC route list in the weekly run', () => {
    const root = join(import.meta.dirname, '..', '..', '..');
    const sh = readFileSync(join(root, 'scripts', 'live', 'live-analyze.sh'), 'utf8');
    expect(sh).not.toMatch(/ROUTES=\(\d/);
    expect(sh).toContain('scripts/live/live-analysis-routes.ts --archive');
    const yml = readFileSync(join(root, '.github', 'workflows', 'live-report-refresh.yml'), 'utf8');
    expect(yml).not.toMatch(/--routes \d/);
    expect(yml).toContain('--routes all');
  });

  // Each archiver's wrangler file binds the bucket the app reads that agency from (Kingston its own, the rest atlas-live).
  it('matches every archiver wrangler bucket', () => {
    const dir = join(import.meta.dirname, '..', '..', '..', 'workers', 'gtfs-rt-archiver');
    const tomls = readdirSync(dir).filter(f => /^wrangler(\.[\w-]+)?\.toml$/.test(f));
    expect(tomls.length).toBeGreaterThan(0);
    for (const f of tomls) {
      const bucket = /bucket_name\s*=\s*"([^"]+)"/.exec(readFileSync(join(dir, f), 'utf8'))?.[1];
      const slug = /^wrangler\.([\w-]+)\.toml$/.exec(f)?.[1];
      expect(bucket, f).toBe((slug && LIVE_ARCHIVE_BUCKET_BY_SLUG[slug]) ?? DEFAULT_LIVE_ARCHIVE_BUCKET);
    }
  });
});

describe('Muni stays inside its 511 limit (CIV-4835)', () => {
  it('records within the key’s hourly cap, at the faster setting only when the cap allows it', () => {
    expect(muniRequestsPerHour(MUNI_SETTING)).toBeLessThanOrEqual(MUNI_511_REQUESTS_PER_HOUR_CAP);
    expect(muniRequestsPerHour(MUNI_FAST)).toBe(120);
    expect(muniRequestsPerHour(MUNI_WITHIN_DEFAULT_CAP)).toBe(40);
    // Today's 60/hour default: 90 s, positions only.
    if (MUNI_511_REQUESTS_PER_HOUR_CAP < 120) {
      expect([livePaceSec('sfmta'), LIVE_POSITIONS_ONLY_SLUGS.includes('sfmta')]).toEqual([90, true]);
    } else {
      expect([livePaceSec('sfmta'), LIVE_POSITIONS_ONLY_SLUGS.includes('sfmta')]).toEqual([60, false]);
    }
  });
});
