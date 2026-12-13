/**
 * CIV-3259: `npm run mcp:versions`, for the manager's hourly check-in: one line saying whether the Mac MCP
 * (atlas-studio-dev, this checkout) and the hosted MCP run the same MCP code. Exits 1 when they differ, 2 when it can't tell.
 */
import { compareBuilds, hostedBuild, localBuild, versionLine } from './versionCheck';

const c = compareBuilds(localBuild(), await hostedBuild());
console.log(versionLine(c));
process.exitCode = c.state === 'differs' ? 1 : c.state === 'unknown' ? 2 : 0;
