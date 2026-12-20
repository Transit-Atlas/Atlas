import { callLogCutoff } from './retention';
import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';
import { clientInfoFrom, type McpClientInfo } from '../../../shared/mcpCallLog';

/**
 * CIV-5464: the hosted server logs each MCP initialize and each refused link to `connections` (migration 0009), so the log
 * shows who connected, with which app, and who was turned away and why. Never a token or key: a refused unknown link is
 * logged with no name at all, and at most one refused row an hour per address (logRefused).
 */
export const CONNECTION_SQL = 'INSERT INTO connections (at, tester, event, reason, client_name, client_version, protocol_version, instructions_hash, server_version, addr_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
export type RefusalReason = 'unknown link' | 'expired link';
export interface ConnectionEvent {
  tester: string | null;
  event: 'initialize' | 'refused';
  reason?: RefusalReason | null;
  client?: McpClientInfo;
  protocolVersion?: string | null;
  instructionsHash?: string | null;
  serverVersion?: string | null;
  /** A short hash of the caller's address, on a refused row only (addressLimit.ts); never the raw address. */
  addrHash?: string | null;
}

export function logConnection(db: D1Database, e: ConnectionEvent, at: Date = new Date()): Promise<unknown> {
  return db.prepare(CONNECTION_SQL).bind(at.toISOString(), e.tester, e.event, e.reason ?? null, e.client?.name ?? null, e.client?.version ?? null,
    e.protocolVersion ?? null, e.instructionsHash ?? null, e.serverVersion ?? null, e.addrHash ?? null).run();
}

/** How long a refused row stands for its address: at most one refused row per address and link name in this window, so two people's expired links on one shared address are both logged. */
export const REFUSED_WINDOW_MS = 60 * 60 * 1000;
/** Whether a refused row for this address hash was already written inside REFUSED_WINDOW_MS. */
export const REFUSED_RECENT_SQL = "SELECT 1 AS one FROM connections WHERE addr_hash = ? AND tester IS ? AND event = 'refused' AND at >= ? LIMIT 1";

/** Writes a refused row unless its address already has one for the same link inside REFUSED_WINDOW_MS; with no address hash it always writes. */
export async function logRefused(db: D1Database, e: ConnectionEvent, addrHash: string | null, at: Date = new Date()): Promise<boolean> {
  if (addrHash) {
    const recent = await db.prepare(REFUSED_RECENT_SQL).bind(addrHash, e.tester, new Date(at.getTime() - REFUSED_WINDOW_MS).toISOString()).first();
    if (recent) return false;
  }
  await logConnection(db, { ...e, addrHash }, at);
  return true;
}

/** The app and protocol an initialize request names, from its raw body; nothing for any other request or a body that isn't JSON. */
export function initializeInfo(body: string | null): { client: McpClientInfo; protocolVersion: string | null } | null {
  if (!body) return null;
  try {
    const m = JSON.parse(body) as { method?: unknown; params?: { clientInfo?: unknown; protocolVersion?: unknown } };
    if (!m || m.method !== 'initialize') return null;
    const p = m.params?.protocolVersion;
    return { client: clientInfoFrom(m.params?.clientInfo), protocolVersion: typeof p === 'string' ? p.slice(0, 40) : null };
  } catch { return null; }
}

/** The first 12 hex of the SHA-256 of the instructions text, so the log shows which instructions a client was sent (#1584). */
export async function instructionsHash(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

/** The connections log ages out with the call log (retention.ts); an Internal link's rows are kept. */
export const DELETE_OLD_CONNECTIONS_SQL = 'DELETE FROM connections WHERE at < ? AND (tester IS NULL OR tester NOT IN (SELECT name FROM testers WHERE kind = ?))';
export async function deleteOldConnections(db: D1Database, now: Date): Promise<number> {
  const res = await db.prepare(DELETE_OLD_CONNECTIONS_SQL).bind(new Date(callLogCutoff(now)).toISOString(), MCP_LINK_KIND_KEPT).run();
  return res.meta.changes ?? 0;
}
