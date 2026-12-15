import { describe, expect, it } from 'vitest';
import { LINK_APPS_SQL } from '../mcpCallLog';
import { linkAppShares, MCP_CHECKS_KEY, MCP_UNKNOWN_APP_KEY } from '../mcpTestTally';

// CIV-5529 (Ryan: "for each mcp url can we track where ppl use it", picked 1): each link's calls per app, from the calls
// already logged; no location, nothing new collected.
describe('a link\'s calls per app (CIV-5529)', () => {
  it('reads only the logged client name per link', () => {
    expect(LINK_APPS_SQL).toBe('SELECT tester, client_name AS client, COUNT(*) AS calls FROM calls WHERE COALESCE(internal_check, 0) = 0 GROUP BY tester, client_name');
  });
  it('gives each app\'s share, busiest first, counting checks together and unnamed clients as Unknown app', () => {
    expect(linkAppShares([
      { client: 'codex-mcp-client', calls: 20 }, { client: 'Anthropic/ClaudeAI', calls: 60 },
      { client: 'check', calls: 5 }, { client: 'g', calls: 5 }, { client: 'mcp', calls: 10 },
    ])).toEqual([
      { key: 'Anthropic/ClaudeAI', calls: 60, share: 0.6 },
      { key: 'codex-mcp-client', calls: 20, share: 0.2 },
      { key: MCP_CHECKS_KEY, calls: 10, share: 0.1 },
      { key: MCP_UNKNOWN_APP_KEY, calls: 10, share: 0.1 },
    ]);
  });
  it('gives nothing for a link with no calls', () => expect(linkAppShares([])).toEqual([]));
});
