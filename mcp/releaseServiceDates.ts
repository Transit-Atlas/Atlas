/**
 * CIV-7507: makes and sends service-dates.json, what each agency runs on each of the next weeks' dates, for the release whose Atlas
 * Studio files mcp/releaseMcpFiles.ts has just built on this machine. A step of its own, after the release is public, so running out
 * of time or failing only means no new table this time. Reads the private archive; writes the one file, inside the release's mcp/ folder.
 *
 *   npx tsx mcp/releaseServiceDates.ts --minutes 10 [--dry-run]
 */
import { existsSync, readFileSync } from 'node:fs';
import { assertKnownFlags } from '../pipeline/cliFlags';
import { r2Get, r2Put } from '../pipeline/r2';
import { splitPaths } from '../shared/mcpSplitStore';
import { releaseMcpPrefix } from '../shared/rules/paths.js';
import type { ServiceDateTable } from '../shared/serviceDates';
import { DATES_FROM_FILE, sendServiceDates, type DatesFrom } from './serviceDatesFile';
import { MCP_FILE_CACHE_SECONDS } from './uploadCheck';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--minutes': 'value', '--dry-run': 'flag' });
const minutes = Number(args[args.indexOf('--minutes') + 1]);
if (!args.includes('--minutes') || !(minutes > 0)) throw new Error('--minutes must say how long it may take.');
const from = existsSync(DATES_FROM_FILE) ? JSON.parse(readFileSync(DATES_FROM_FILE, 'utf8')) as DatesFrom : null;
const key = from && `${releaseMcpPrefix(from.releaseId)}/${splitPaths.serviceDates}`;
const sent = await sendServiceDates(from, async () => { const body = await r2Get(key!); return body ? JSON.parse(body) as ServiceDateTable : null; },
  async text => { if (!args.includes('--dry-run')) await r2Put(key!, text, 'application/json', { cacheControl: `public, max-age=${MCP_FILE_CACHE_SECONDS}` }); }, minutes * 60_000);
// An archive read still waiting for its answer would keep the step open.
// No table, one with no agency in it, or an agency whose file couldn't be read, is a fault: the daily job then opens its issue.
process.exit(sent && sent.agencies && !sent.faults ? 0 : 1);
