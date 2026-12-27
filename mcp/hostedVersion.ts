/** The version and code hash the hosted MCP says it runs, or null when its health check can't be read (CIV-5773). */
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { WORKER_HEALTH_PATH } from '../shared/rules/paths';
import type { HostedVersion } from './deployVersion';

export async function hostedVersion(): Promise<HostedVersion | null> {
  try {
    const res = await fetch(`${MCP_PILOT_ORIGIN}${WORKER_HEALTH_PATH}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const b = (await res.json()) as { version?: unknown; code?: unknown };
    return { version: typeof b.version === 'string' ? b.version : null, code: typeof b.code === 'string' ? b.code : null };
  } catch { return null; }
}
