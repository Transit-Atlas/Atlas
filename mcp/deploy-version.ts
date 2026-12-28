/** CIV-5773: prints the version the daily deploy gives the hosted MCP (deployVersion.ts), for its MCP_VERSION. */
import { appendFileSync } from 'node:fs';
import { readMcpHealth } from '../pipeline/releaseGuard';
import { deployVersion, type HostedVersion } from './deployVersion';
import { hostedVersion } from './hostedVersion';
import { mcpCodeHash } from './versionCheck';

const code = mcpCodeHash();
if (!code) { console.error('deploy-version: no MCP code hash (not a git checkout?)'); process.exit(1); }
let unreachable: string[] = [];
// Asked again as the publish does (CIV-4641): the deploy ends red without it, and a waiting release only publishes after a green one.
const hosted = (await readMcpHealth(() => hostedVersion(unreachable = []))) as HostedVersion | null;
if (!hosted) {
  console.error(`::warning::deploy-version: the hosted MCP health check could not be read (${unreachable.join('; ')}), so the Worker keeps the number it has (CIV-7862).`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'version_unread=true\n'); // the deploy fails at its end on this (CIV-7862)
}
// Nothing when it's unread: the hosted number may be ahead of the repo's, and going back would give one number to two builds.
console.log(hosted ? deployVersion(code, hosted) : '');
