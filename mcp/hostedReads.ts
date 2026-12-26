/**
 * What the hosted MCP says it can read (its /health `reads`), asked before a release packs or reuses files (CIV-6370).
 * CIV-6257: Cloudflare refuses GitHub's runners on the custom domain (HTTP 403, CIV-4641), and that refusal was taken for "can't read
 * them yet", so every release wrote all 44,600 files. The Worker's own workers.dev address is asked next, as publish does.
 */
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { MCP_WORKERS_DEV_ORIGIN } from '../shared/rules/paths.js';
import { askMcpHealth, readMcpHealth } from '../pipeline/releaseGuard.js';

export interface HostedReads {
  /** Why files of this kind can't be used, or null when the hosted MCP reads them. */
  cannot(feature: string, name: string): string | null;
}

export async function hostedReads(get?: Parameters<typeof askMcpHealth>[2], retryMs?: number): Promise<HostedReads> {
  const unreachable: string[] = [];
  const health = await readMcpHealth(() => { unreachable.length = 0; return askMcpHealth([MCP_PILOT_ORIGIN, MCP_WORKERS_DEV_ORIGIN], unreachable, get); }, undefined, retryMs);
  const reads = (health as { reads?: unknown } | null)?.reads;
  return {
    cannot: (feature, name) => {
      if (health == null) return `the hosted MCP did not answer (${unreachable.join('; ')})`;
      return Array.isArray(reads) && reads.includes(feature) ? null : `the hosted MCP does not report reading ${name} yet`;
    },
  };
}
