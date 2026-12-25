import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LinearClient } from '../../../shared/linearClient';
import { MCP_BUSY_LINK_CALLS_A_DAY } from '../../../shared/rules/limits';
import { BUSY_LINKS_CRON, BUSY_LINKS_SQL, busyLinkTitle, reportBusyLinks } from './busyLinks';

describe('the alert for a link making far more calls than normal (CIV-7286)', () => {
  const now = new Date('2026-12-24T15:47:00Z');
  const db = (rows: { name: string; calls: number }[], asked: unknown[] = []) => ({ prepare: (sql: string) => ({ bind: (...a: unknown[]) => { asked.push(sql, ...a); return { all: async () => ({ results: rows }) }; } }) }) as unknown as D1Database;
  const linear = (known: string[]) => {
    const made: { title: string; description: string }[] = [];
    const client = {
      query: async (_q: string, v: { title: string }) => ({ issues: { nodes: known.includes(v.title) ? [{ id: '1' }] : [] } }),
      createIssue: async (i: { title: string; description: string }) => { made.push(i); known.push(i.title); return { id: '1' }; },
    } as unknown as LinearClient;
    return { client, made };
  };
  it('files one item per link per day, and none again the next hour', async () => {
    const { client, made } = linear([]);
    const asked: unknown[] = [];
    const rows = [{ name: 'checks', calls: MCP_BUSY_LINK_CALLS_A_DAY + 1 }];
    expect(await reportBusyLinks(db(rows, asked), client, now)).toBe(1);
    expect(asked).toEqual([BUSY_LINKS_SQL, '2026-12-24T00:00:00.000Z', MCP_BUSY_LINK_CALLS_A_DAY]);
    expect(await reportBusyLinks(db(rows), client, now)).toBe(0);
    expect(made.map(i => i.title)).toEqual([busyLinkTitle('checks', '2026-12-24')]);
    expect(await reportBusyLinks(db(rows), client, new Date('2026-12-25T01:47:00Z'))).toBe(1);
  });
  it('files nothing when no link is past the number', async () => {
    const { client, made } = linear([]);
    expect(await reportBusyLinks(db([]), client, now)).toBe(0);
    expect(made).toEqual([]);
  });
  it('runs on its own hourly cron, apart from the daily cleanup', () => {
    expect(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).toContain(`"${BUSY_LINKS_CRON}"`);
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(index.slice(index.indexOf('async scheduled('))).toContain('controller.cron === BUSY_LINKS_CRON');
  });
});
