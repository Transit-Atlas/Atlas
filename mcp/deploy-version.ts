/** CIV-5773: prints the version the daily deploy gives the hosted MCP (deployVersion.ts), for its MCP_VERSION. */
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { WORKER_HEALTH_PATH } from '../shared/rules/paths';
import { deployVersion, type HostedVersion } from './deployVersion';
import { mcpCodeHash } from './versionCheck';

const code = mcpCodeHash();
if (!code) { console.error('deploy-version: no MCP code hash (not a git checkout?)'); process.exit(1); }
let hosted: HostedVersion | null = null;
try {
  const res = await fetch(`${MCP_PILOT_ORIGIN}${WORKER_HEALTH_PATH}`, { signal: AbortSignal.timeout(10_000) });
  if (res.ok) { const b = (await res.json()) as { version?: unknown; code?: unknown }; hosted = { version: typeof b.version === 'string' ? b.version : null, code: typeof b.code === 'string' ? b.code : null }; }
} catch { hosted = null; }
if (!hosted) console.error('::warning::deploy-version: the hosted MCP health check could not be read, so the repo version is used (CIV-5773).');
console.log(deployVersion(code, hosted));
