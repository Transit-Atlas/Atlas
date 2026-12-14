/** CIV-5498: prints this checkout's MCP code hash (versionCheck.mcpCodeHash), for the daily deploy's CODE_HASH. */
import { mcpCodeHash } from './versionCheck';

const hash = mcpCodeHash();
if (!hash) { console.error('code-hash: no MCP code hash (not a git checkout?)'); process.exit(1); }
console.log(hash);
