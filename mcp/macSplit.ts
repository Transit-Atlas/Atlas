/**
 * CIV-5875 (Atlas-Internal#1843): the release's split build (splitRelease.ts) run as the Mac, so agencies whose MCP setting
 * is "mac" get their files. Started only by macAgencies.ts inside the local server, into tmp/mac-mcp; never by the release
 * build, which runs splitRelease.ts itself as "public".
 *
 *   ATLAS_MCP_DATA_DIR=<route files> npx tsx mcp/macSplit.ts <out dir> <slug ...>
 */
import '../shared/agencyShowsMac';

await import('./splitRelease');
