import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONNECTION_SQL, DELETE_OLD_CONNECTIONS_SQL, deleteOldConnections, initializeInfo, instructionsHash, logConnection } from './connections';

// CIV-5464: the hosted server logs each initialize (app, protocol, instructions hash) and each refused link (unknown or
// expired) to `connections`, never a token or key.
function fakeDb() {
  const runs: Array<{ sql: string; values: unknown[] }> = [];
  const db = { prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ run: async () => { runs.push({ sql, values }); return { meta: { changes: 2 } }; } }) }) };
  return { db: db as unknown as D1Database, runs };
}

describe('connections log (CIV-5464)', () => {
  it('logs an initialize with its app, protocol, instructions hash and server version', async () => {
    const { db, runs } = fakeDb();
    const at = new Date('2026-12-13T20:00:00Z');
    await logConnection(db, { tester: 'Marketing demo', event: 'initialize', client: { name: 'claude-ai', version: '0.1.0' }, protocolVersion: '2025-06-18', instructionsHash: 'abc123abc123', serverVersion: '3.6.0+deadbee' }, at);
    expect(runs).toEqual([{ sql: CONNECTION_SQL, values: ['2026-12-13T20:00:00.000Z', 'Marketing demo', 'initialize', null, 'claude-ai', '0.1.0', '2025-06-18', 'abc123abc123', '3.6.0+deadbee'] }]);
  });

  it('logs an unknown link with no name, and the app its initialize named', async () => {
    const { db, runs } = fakeDb();
    const init = initializeInfo(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'cursor', version: '2.1' } } }));
    await logConnection(db, { tester: null, event: 'refused', reason: 'unknown link', client: init?.client, protocolVersion: init?.protocolVersion });
    expect(runs[0].values.slice(1, 7)).toEqual([null, 'refused', 'unknown link', 'cursor', '2.1', '2025-06-18']);
  });

  it('reads the app only from an initialize request', () => {
    expect(initializeInfo(JSON.stringify({ method: 'tools/call', params: { clientInfo: { name: 'x' } } }))).toBeNull();
    expect(initializeInfo('not json')).toBeNull();
    expect(initializeInfo(null)).toBeNull();
    expect(initializeInfo(JSON.stringify({ method: 'initialize', params: {} }))).toEqual({ client: { name: null, version: null }, protocolVersion: null });
  });

  it('hashes the instructions to 12 hex, the same text the same hash', async () => {
    const a = await instructionsHash('Always call these tools');
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(await instructionsHash('Always call these tools')).toBe(a);
    expect(await instructionsHash('Other text')).not.toBe(a);
  });

  it('ages out with the call log, keeping Internal links', async () => {
    const { db, runs } = fakeDb();
    expect(await deleteOldConnections(db, new Date('2026-12-13T00:00:00Z'))).toBe(2);
    expect(runs[0].sql).toBe(DELETE_OLD_CONNECTIONS_SQL);
  });

  it('the worker logs both refusals and every initialize, and never binds the token', () => {
    const src = readFileSync(join(import.meta.dirname, 'index.ts'), 'utf8');
    expect(src).toMatch(/refused\(null, 'unknown link'\)/);
    expect(src).toMatch(/refused\(tester\.name, 'expired link'\)/);
    expect(src).toMatch(/event: 'initialize'/);
    expect(src).not.toMatch(/logConnection\([^)]*token/);
    expect(readFileSync(join(import.meta.dirname, '../migrations/0009_connections.sql'), 'utf8')).not.toMatch(/\btoken\w*\s+TEXT/i);
  });
});
