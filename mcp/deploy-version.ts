/** CIV-5773: prints the version the daily deploy gives the hosted MCP (deployVersion.ts), for its MCP_VERSION. */
import { deployVersion } from './deployVersion';
import { hostedVersion } from './hostedVersion';
import { mcpCodeHash } from './versionCheck';

const code = mcpCodeHash();
if (!code) { console.error('deploy-version: no MCP code hash (not a git checkout?)'); process.exit(1); }
const hosted = await hostedVersion();
if (!hosted) console.error('::warning::deploy-version: the hosted MCP health check could not be read, so the repo version is used (CIV-5773).');
console.log(deployVersion(code, hosted));
