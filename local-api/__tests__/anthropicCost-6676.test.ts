import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isStrayAtlasKey, keysSpendByDay, readCostReport } from '../anthropicCost';
import { costReportFigure } from '../../shared/apiSpend';

const WS = [{ id: 'w1', name: 'Atlas API chats' }, { id: 'w2', name: 'MCP tests' }, { id: 'w3', name: 'Atlas agents' }, { id: 'w9', name: 'Other app' }];
const day = (date: string, rows: Array<[string | null, string]>) => ({ starting_at: `${date}T00:00:00Z`, results: rows.map(([workspace_id, amount]) => ({ workspace_id, amount, currency: 'USD' })) });
const reply = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body });

describe('API spend from the cost report (CIV-6676)', () => {
  it('adds Atlas\'s workspaces only, reading amounts as cents', () => {
    const names = new Map(WS.map(w => [w.id, w.name]));
    const f = costReportFigure([day('2026-12-20', [['w1', '12000'], ['w2', '350.5'], [null, '9900'], ['w9', '100']]), day('2026-12-21', [['w3', '50']])], names);
    expect(f).toEqual({ totalUsd: 124.005, firstDate: '2026-12-20', byDay: { '2026-12-20': 123.505, '2026-12-21': 0.5 } });
  });
  it('never turns a failed or empty read into a figure', () => {
    expect(costReportFigure([], new Map(WS.map(w => [w.id, w.name])))).toBeNull();
    expect(costReportFigure([day('2026-12-20', [['w9', '100']])], new Map([['w9', 'Other app']]))).toBeNull();
  });
  it('reads every page, and leaves the card out on no key or any failed page', async () => {
    const warns: string[] = [];
    const calls: string[] = [];
    const fetchFn = async (url: string) => {
      calls.push(url);
      if (url.includes('/workspaces')) return reply({ data: WS, has_more: false });
      if (url.includes('/api_keys')) return reply({ data: [{ id: 'k1', name: 'study', workspace_id: null }], has_more: false });
      return url.includes('page=p2') ? reply({ data: [day('2026-12-21', [['w2', '200']])], has_more: false }) : reply({ data: [day('2026-12-20', [['w1', '100']])], has_more: true, next_page: 'p2' });
    };
    expect(await readCostReport(new Date('2026-12-21T12:00:00Z'), 'k', fetchFn, w => warns.push(w))).toMatchObject({ totalUsd: 3 });
    expect(calls.filter(u => u.includes('cost_report'))).toHaveLength(2);
    expect(await readCostReport(new Date(), null, fetchFn, w => warns.push(w))).toBeNull();
    expect(await readCostReport(new Date(), 'k', async () => reply({ error: {} }, false, 401), w => warns.push(w))).toBeNull();
    expect(warns.join('\n')).toMatch(/no admin key/);
    expect(warns.join('\n')).toMatch(/answered 401/);
  });
  it('the daily job reads the cost report, not the job records', () => {
    const src = readFileSync('local-api/build-stats.ts', 'utf8');
    expect(src).toMatch(/async function countedBuildStats[\s\S]{0,300}readCostReport\(\)/);
  });
  it('prices an Atlas key left in Default exactly from its tokens, or not at all', () => {
    expect(isStrayAtlasKey({ name: 'atlas-mcp-tests', workspace_id: null })).toBe(true);
    expect(isStrayAtlasKey({ name: 'atlas-api1', workspace_id: 'w1' })).toBe(false);
    expect(isStrayAtlasKey({ name: 'study', workspace_id: null })).toBe(false);
    const row = (o: object) => ({ model: 'm', context_window: '0-200k', service_tier: 'standard', ...o });
    const orgUsage = [{ starting_at: '2026-12-10T00:00:00Z', results: [row({ output_tokens: 1000, cache_read_input_tokens: 4000 })] }];
    const orgCost = [{ starting_at: '2026-12-10T00:00:00Z', results: [
      { amount: '2500', cost_type: 'tokens', model: 'm', context_window: '0-200k', service_tier: 'standard', token_type: 'output_tokens' },
      { amount: '200', cost_type: 'tokens', model: 'm', context_window: '0-200k', service_tier: 'standard', token_type: 'cache_read_input_tokens' }] }];
    const keyUsage = [{ starting_at: '2026-12-10T00:00:00Z', results: [row({ output_tokens: 100, cache_read_input_tokens: 400 })] }];
    expect(keysSpendByDay(keyUsage, orgUsage, orgCost)).toEqual({ '2026-12-10': 2.7 });
    expect(keysSpendByDay([{ starting_at: '2026-12-10T00:00:00Z', results: [row({ uncached_input_tokens: 5 })] }], orgUsage, orgCost)).toBeNull();
    expect(keysSpendByDay([{ starting_at: '2026-12-10T00:00:00Z', results: [row({ server_tool_use: { web_search_requests: 1 } })] }], orgUsage, orgCost)).toBeNull();
    const withSearch = [{ starting_at: '2026-12-10T00:00:00Z', results: [row({ output_tokens: 1000, cache_read_input_tokens: 4000, server_tool_use: { web_search_requests: 10 } })] }];
    const searchCost = [{ starting_at: '2026-12-10T00:00:00Z', results: [...orgCost[0].results, { amount: '10', cost_type: 'web_search' }] }];
    expect(keysSpendByDay([{ starting_at: '2026-12-10T00:00:00Z', results: [row({ server_tool_use: { web_search_requests: 3 } })] }], withSearch, searchCost)).toEqual({ '2026-12-10': 0.03 });
  });
});
