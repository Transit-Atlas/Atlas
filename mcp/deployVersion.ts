/**
 * CIV-5773 (Ryan: "we still have the same versionmultiple times omfg"): the version the daily deploy gives the hosted MCP,
 * so different MCP code never ships under one number. The hosted Worker's health check says which version and code hash it
 * runs; when the code changed and the hosted number isn't behind the repo's SERVER_VERSION, the deploy takes the next patch
 * number itself. Same code keeps its number. No commit back to the repo: the hosted number lives on the Worker (MCP_VERSION).
 */
import { SERVER_VERSION } from './toolDefs';
import { compareVersionsNewestFirst } from '../shared/mcpCallLog';

export interface HostedVersion { version: string | null; code: string | null }

const bumpPatch = (v: string) => { const p = v.split('.').map(Number); p[2] = (p[2] ?? 0) + 1; return p.join('.'); };
/** a is newer than b. */
const newer = (a: string, b: string) => compareVersionsNewestFirst(a, b) < 0;

export function deployVersion(codeHash: string, hosted: HostedVersion | null, repo = SERVER_VERSION): string {
  // Workers deployed before CIV-5773 don't give a version; their number was the repo's then, read here as the same.
  const live = hosted?.version ?? repo;
  if (newer(repo, live)) return repo; // a hand bump in the repo wins.
  if (!hosted?.code || hosted.code === codeHash) return live;
  return bumpPatch(live);
}
