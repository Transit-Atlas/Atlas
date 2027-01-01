import { describe, expect, it } from 'vitest';
import { MCP_DAILY_CALL_CAP_DEFAULT, MCP_DAILY_CAP_BY_KIND } from '../mcpTesters';

describe('the calls a day a new MCP link starts at (CIV-7413)', () => {
  it('is 2,000 for agency staff: rules-build.md, "Daily caps" (CIV-4353, 2026-12-06)', () => {
    expect(MCP_DAILY_CAP_BY_KIND.agency, 'rules-build.md, "Daily caps" (CIV-4353): agency staff links get 2,000 a day').toBe(2000);
  });
  it('stays at the shared 300 for outside testers, and blank (no limit) for Internal', () => {
    expect(MCP_DAILY_CALL_CAP_DEFAULT).toBe(300);
    expect(MCP_DAILY_CAP_BY_KIND.tester).toBe(MCP_DAILY_CALL_CAP_DEFAULT);
    expect(MCP_DAILY_CAP_BY_KIND.internal).toBeNull();
  });
});
