import { describe, expect, it } from 'vitest';
import { listRow } from './listRow';

// 2026-12-10: a plain read of GET /admin/testers must never carry an Internal link's token.
describe('tester list rows hide full links unless asked (?links=1)', () => {
  const row = { name: 'Copilot trial', kind: 'internal', full_link: 'https://example.test/t/SECRET/mcp', calls: 3 };
  it('leaves the full link out of a plain read, saying only that one is kept', () => {
    const out = listRow(row, false);
    expect(out).not.toHaveProperty('full_link');
    expect(JSON.stringify(out)).not.toContain('SECRET');
    expect(out.has_full_link).toBe(true);
  });
  it('gives the full link when the page asks for links', () => {
    expect(listRow(row, true).full_link).toBe(row.full_link);
  });
  it('says no link is kept for a link without one', () => {
    expect(listRow({ name: 'x', full_link: null }, false).has_full_link).toBe(false);
  });
});
