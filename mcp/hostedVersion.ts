/** The version and code hash the hosted MCP says it runs, or null when its health check can't be read (CIV-5773). */
import { askMcpHealth } from '../pipeline/releaseGuard';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { MCP_WORKERS_DEV_ORIGIN } from '../shared/rules/paths';
import type { HostedVersion } from './deployVersion';

/**
 * CIV-7862: asks both of the MCP's addresses, as the publish does. Cloudflare refuses GitHub's machines on the first, so the
 * daily deploy never knew the hosted number and never raised it. `unreachable` collects why each address gave no answer.
 */
export async function hostedVersion(unreachable: string[] = [], get?: Parameters<typeof askMcpHealth>[2]): Promise<HostedVersion | null> {
  const b = (await askMcpHealth([MCP_PILOT_ORIGIN, MCP_WORKERS_DEV_ORIGIN], unreachable, get)) as { version?: unknown; code?: unknown; versionCode?: unknown } | null;
  // The code its number was given to: a deploy that couldn't read the number keeps it on newer code (CIV-7868).
  const code = b?.versionCode ?? b?.code;
  return b && { version: typeof b.version === 'string' ? b.version : null, code: typeof code === 'string' ? code : null };
}
