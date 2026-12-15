/**
 * CIV-5875 (Atlas-Internal#1843): the release's split build run as the Mac, so agencies the hosted split lacks get their
 * files. Started only by the local server's Mac-agencies loader, into tmp/mac-mcp; never by the release
 * build, which runs the split build itself as "public".
 *
 *   ATLAS_MCP_DATA_DIR=<route files> npx tsx mcp/macSplit.ts <out dir> <slug ...>
 */
import '../shared/agencyShowsMac';

await import('./splitRelease');
