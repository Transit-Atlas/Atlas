import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MCP_LINK_EXPIRY_DAYS_DEFAULT, MCP_LINK_KINDS, mcpLinkExpired, mcpLinkExpiresAt } from '../../../shared/mcpLinks';

// CIV-4992 (Ryan, 2026-12-10, picked 1): links can expire, 30 days by default for External and Agency links, none for Internal;
// every link made before this keeps no expiry; an expired link is refused in plain words.
describe('MCP link expiry (CIV-4992)', () => {
  it('defaults to 30 days for External and Agency links and none for Internal', () => {
    expect(MCP_LINK_EXPIRY_DAYS_DEFAULT).toEqual({ internal: null, tester: 30, agency: 30 });
    for (const k of MCP_LINK_KINDS) expect(k in MCP_LINK_EXPIRY_DAYS_DEFAULT).toBe(true);
  });
  it('works out the expiry and reads it, a link with none never expiring', () => {
    const made = new Date('2026-12-10T12:00:00Z');
    const at = mcpLinkExpiresAt(made, 30);
    expect(at).toBe('2027-01-09T12:00:00.000Z');
    expect(mcpLinkExpired(at, new Date('2027-01-09T11:59:00Z'))).toBe(false);
    expect(mcpLinkExpired(at, new Date('2027-01-09T12:00:00Z'))).toBe(true);
    expect(mcpLinkExpiresAt(made, null)).toBeNull();
    expect(mcpLinkExpired(null, new Date('2100-01-01T00:00:00Z'))).toBe(false);
  });
  it('refuses an expired link before it reaches the tools, and stores the expiry when a link is made', () => {
    const src = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    const refuse = src.indexOf('mcpLinkExpired(tester.expiresAt');
    expect(refuse).toBeGreaterThan(-1);
    expect(refuse).toBeLessThan(src.indexOf('return await handleMcp(request, env, ctx, tester, run)'));
    expect(src).toMatch(/INSERT INTO testers \([^)]*expires_at\)/);
    const migration = readFileSync(join(__dirname, '../migrations/0005_link_expiry.sql'), 'utf8');
    expect(migration).toMatch(/ALTER TABLE testers ADD COLUMN expires_at TEXT;/);
    expect(migration).not.toMatch(/UPDATE testers/);
  });
});
