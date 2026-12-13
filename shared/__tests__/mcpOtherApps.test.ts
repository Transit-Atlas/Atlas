import { describe, expect, it } from 'vitest';
import { MCP_OTHER_APPS_KEY, withOtherApps } from '../mcpCallLog';

// Ryan, on the Calls by app table ("What is t", picked 1): apps with only one or two calls share one "Other" row.
describe('Calls by app: one Other row (Ryan, "What is t")', () => {
  it('folds apps with one or two calls into Other and keeps the rest', () => {
    const rows = withOtherApps([
      { key: 'claude', calls: 300, errors: 3, badInput: 0, averageMs: 400, maxMs: 2000 },
      { key: 't', calls: 1, errors: 0, badInput: 0, averageMs: 741, maxMs: 741 },
      { key: 'g', calls: 2, errors: 1, badInput: 0, averageMs: 200, maxMs: 300 },
    ]);
    expect(rows.map(r => r.key)).toEqual(['claude', MCP_OTHER_APPS_KEY]);
    expect(rows[1]).toMatchObject({ calls: 3, errors: 1, maxMs: 741 });
  });
});
