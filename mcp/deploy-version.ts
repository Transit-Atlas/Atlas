/** CIV-5773: prints the version the daily deploy gives the hosted MCP (deployVersion.ts), for its MCP_VERSION. */
import { appendFileSync } from 'node:fs';
import { deployVersion } from './deployVersion';
import { hostedVersion } from './hostedVersion';
import { mcpCodeHash } from './versionCheck';

const code = mcpCodeHash();
if (!code) { console.error('deploy-version: no MCP code hash (not a git checkout?)'); process.exit(1); }
const unreachable: string[] = [];
const hosted = await hostedVersion(unreachable);
if (!hosted) {
  console.error(`::warning::deploy-version: the hosted MCP health check could not be read (${unreachable.join('; ')}), so the repo version is used (CIV-5773).`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'version_unread=true\n'); // the deploy fails at its end on this (CIV-7862)
}
console.log(deployVersion(code, hosted));
