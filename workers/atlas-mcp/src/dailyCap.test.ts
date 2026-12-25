import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_LINK_KINDS, MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';
import { MCP_DAILY_CALL_CAP_DEFAULT } from '../../../shared/mcpTesters';
import { dailyCapFor, overDailyCap } from './dailyCap';

describe('daily call cap per link', () => {
  const env = { DAILY_CALL_CAP: '300' };
  it('gives a link its own cap where it has one and everyone else the shared one', () => {
    expect(dailyCapFor(2000, env)).toBe(2000);
    expect(dailyCapFor(null, env)).toBe(300);
    expect(dailyCapFor(undefined, env)).toBe(300);
    expect(dailyCapFor(0, env)).toBe(300);
  });
  it('keeps the shared cap in both deploy configs and reads each link\'s own from its record', () => {
    for (const f of ['wrangler.jsonc', 'wrangler.pilot-test.jsonc']) {
      const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(text).toContain(`"DAILY_CALL_CAP": "${MCP_DAILY_CALL_CAP_DEFAULT}"`);
      expect(text).not.toMatch(/TESTER_DAILY_CAPS/);
    }
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toContain('dailyCapFor(tester.dailyCap, env)');
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toContain('overDailyCap(tester, env)');
  });
  it('lets Internal links skip the shared daily cap, but keep to a cap of their own (CIV-4347; Ryan 2026-12-10)', () => {
    expect(overDailyCap({ kind: MCP_LINK_KIND_KEPT, dailyCap: null, used: 100_000 }, env)).toBe(false);
    // Ryan, 2026-12-10: "Then for internal we should be able to change limits if needed": a set cap applies to Internal too.
    expect(overDailyCap({ kind: MCP_LINK_KIND_KEPT, dailyCap: 5000, used: 5000 }, env)).toBe(true);
    expect(overDailyCap({ kind: MCP_LINK_KIND_KEPT, dailyCap: 5000, used: 4999 }, env)).toBe(false);
  });
  it('holds every other kind of link to its cap (CIV-4347)', () => {
    for (const kind of MCP_LINK_KINDS.filter(k => k !== MCP_LINK_KIND_KEPT)) {
      expect(overDailyCap({ kind, dailyCap: null, used: 299 }, env)).toBe(false);
      expect(overDailyCap({ kind, dailyCap: null, used: 300 }, env)).toBe(true);
      expect(overDailyCap({ kind, dailyCap: 2000, used: 1999 }, env)).toBe(false);
      expect(overDailyCap({ kind, dailyCap: 2000, used: 2000 }, env)).toBe(true);
    }
    expect(overDailyCap({ kind: null, dailyCap: null, used: 300 }, env)).toBe(true);
  });
  it('checks the limit a minute before the daily cap, so Internal links keep one (CIV-4347)', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const minute = src.indexOf('minuteLimiter(tester.kind, env).limit({ key: tester.name })');
    const daily = src.indexOf('overDailyCap(tester, env)');
    expect(minute).toBeGreaterThan(-1);
    expect(daily).toBeGreaterThan(minute);
    expect(src).toContain('SELECT t.name, t.kind, t.daily_cap');
  });
});
