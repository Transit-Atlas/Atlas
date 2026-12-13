import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLOCKED_MINUTE_SQL, blockedMinute, countBlockedCall, deleteOldBlocked } from './blockedCalls';

// CIV-5453 (Ryan, 2026-12-13, picked 1): blocked lookups counted per link per minute, one row per minute with any blocked
// call, in the D1 call log; only the link, the minute and the count.
type Row = { tester: string; minute: string; count: number };
function fakeDb() {
  const rows = new Map<string, Row>();
  const db = {
    prepare: (sql: string) => ({
      bind: (...v: string[]) => ({
        run: async () => {
          if (sql === BLOCKED_MINUTE_SQL) {
            const k = `${v[0]}|${v[1]}`;
            const r = rows.get(k);
            if (r) r.count++; else rows.set(k, { tester: v[0], minute: v[1], count: 1 });
            return { meta: { changes: 1 } };
          }
          let n = 0;
          for (const [k, r] of rows) if (r.minute < v[0]) { rows.delete(k); n++; }
          return { meta: { changes: n } };
        },
      }),
    }),
  };
  return { db: db as unknown as D1Database, rows };
}

describe('blocked lookups per link per minute (CIV-5453)', () => {
  it('one row per link and minute, counting each blocked call', async () => {
    const { db, rows } = fakeDb();
    await countBlockedCall(db, 'alice', new Date('2026-12-13T19:42:05Z'));
    await countBlockedCall(db, 'alice', new Date('2026-12-13T19:42:59Z'));
    await countBlockedCall(db, 'alice', new Date('2026-12-13T19:43:01Z'));
    await countBlockedCall(db, 'bob', new Date('2026-12-13T19:42:30Z'));
    expect([...rows.values()]).toEqual([
      { tester: 'alice', minute: '2026-12-13T19:42', count: 2 },
      { tester: 'alice', minute: '2026-12-13T19:43', count: 1 },
      { tester: 'bob', minute: '2026-12-13T19:42', count: 1 },
    ]);
    expect(blockedMinute(new Date('2026-01-02T03:04:59.999Z'))).toBe('2026-01-02T03:04');
  });

  it('stores only the link, the minute and the count', () => {
    const migration = readFileSync(join(__dirname, '../migrations/0008_blocked_calls.sql'), 'utf8');
    const columns = [...migration.matchAll(/^\s+(\w+) (TEXT|INTEGER)/gm)].map(m => m[1]);
    expect(columns).toEqual(['tester', 'minute', 'count']);
    expect(migration).toMatch(/PRIMARY KEY \(tester, minute\)/);
    expect(BLOCKED_MINUTE_SQL).toMatch(/ON CONFLICT \(tester, minute\) DO UPDATE SET count = count \+ 1/);
  });

  it('counts both kinds of block in the tool call path, and ages rows out with the call log', async () => {
    const src = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    expect(src).toContain("if (!success) { blocked(); return limited(");
    expect(src).toMatch(/freeingCallOffset\(tester\.used, cap\)\);\n\s+blocked\(\);\n\s+return limited\(/);
    expect(src).toContain('deleteOldBlocked(env.DB, new Date())');
    const { db, rows } = fakeDb();
    await countBlockedCall(db, 'alice', new Date('2024-01-01T00:00:00Z'));
    await countBlockedCall(db, 'alice', new Date('2026-12-13T00:00:00Z'));
    expect(await deleteOldBlocked(db, new Date('2026-12-13T12:00:00Z'))).toBe(1);
    expect([...rows.values()].map(r => r.minute)).toEqual(['2026-12-13T00:00']);
  });
});
