/**
 * CIV-2914: the current release's split MCP files, the store the hosted server reads (workers/atlas-mcp), for every local
 * reader of MCP data (atlas-studio-dev, Studio's route-now endpoint). The server and Studio's pages
 * read straight from the cloud, never a copy on this Mac (Ryan, 2026-11-21, CIV-2014); a script keeps what it reads while that build of
 * the release is live, since each start is billed for every file again (macReadCopy.ts, CIV-7818). The pointer is re-read
 * at most once a minute, so a release published while a server runs is picked up.
 */
import '../scripts/ops/count-reads.mjs'; // CIV-7818: a script started without run-heavy.sh is counted too
import * as data from './atlasData';
import { splitStore, urlReader } from '../shared/mcpSplitStore';
import { checkMcpRelease, noReleaseMessage } from '../shared/mcpRelease';
import { R2_PUBLIC_URL } from '../shared/config';
import { MCP_POINTER_RECHECK_MS } from '../shared/rules/limits';
import type { AtlasStore } from '../shared/mcpStore';
import { folderReader } from './folderReader';
import { keptOnMac } from './macReadCopy';
import { macSplitFolder, missingFromSplit, overlayStore } from './macAgencies';

const POINTER_TIMEOUT_MS = 5_000;
/** Round 5 call log (2026-12-08): a file read with no time limit hung for 15 minutes (list_agencies, 906 s), so each read gets one. */
const FILE_TIMEOUT_MS = 30_000;
let loaded: { releaseId: string; checkedAt: number; stamp?: string } | null = null;

/** Points the tools at the current release; throws when none can be read (the caller says Atlas couldn't answer). */
export async function useCurrentRelease({ straight = false }: { /** Never a copy on this Mac: the server's and Studio's pages'. */ straight?: boolean } = {}): Promise<void> {
  const now = Date.now();
  if (loaded && now - loaded.checkedAt < MCP_POINTER_RECHECK_MS) return;
  const check = await checkMcpRelease(R2_PUBLIC_URL, { signal: AbortSignal.timeout(POINTER_TIMEOUT_MS) });
  if (check.kind === 'ready') {
    // CIV-4852: the daily rebuild rewrites a live release's files in place; a new manifest build time reloads them.
    if (check.releaseId !== loaded?.releaseId || check.builtAt !== loaded.stamp) {
      const cloud: typeof fetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
      const split = splitStore(urlReader(check.base, undefined, straight ? cloud : keptOnMac(check.base, check.builtAt, cloud)));
      data.useStore(withMacAgencies(split));
      void useMacAgencies(split, check.releaseId, check.builtAt ?? 'unstamped');
    }
    loaded = { releaseId: check.releaseId, checkedAt: now, stamp: check.builtAt };
  } else if (loaded) {
    // The pointer moved before the new release's MCP files were up: the release loaded keeps answering (as the hosted server does).
    loaded = { ...loaded, checkedAt: now };
  } else throw new Error(noReleaseMessage(check));
}

/**
 * CIV-5875 (Atlas-Internal#1843): on the Mac, the agencies the MCP may answer for here that the split lacks (a "mac"
 * setting, or one opened since the release was built) are read from split files built here for the release
 * (macAgencies.ts) on top of the hosted split. The last built folder keeps answering while a new release's is built.
 */
let mac: { folder: string; slugs: Set<string> } | null = null;
const withMacAgencies = (split: AtlasStore): AtlasStore =>
  mac ? overlayStore(split, splitStore(folderReader(mac.folder)), mac.slugs) : split;
async function useMacAgencies(split: AtlasStore, releaseId: string, stamp: string): Promise<void> {
  const slugs = await missingFromSplit(split).catch(() => []);
  if (!slugs.length) return;
  const folder = await macSplitFolder(releaseId, stamp, slugs, line => console.error(`Agencies the split lacks: ${line}`)).catch(() => null);
  if (!folder || loaded?.releaseId !== releaseId || loaded.stamp !== stamp) return;
  mac = { folder, slugs: new Set(slugs) };
  data.useStore(withMacAgencies(split));
  console.error(`Answered here from files built on this Mac: ${slugs.join(', ')}`);
}
