/**
 * list_agencies' two product lists: which agencies History has (CIV-5382, Atlas-Internal#1655) and which Atlas Live records
 * (CIV-5274, Atlas-Internal#1633). Each groups a parent's feeds into one row, as the agency list does, and narrows by the
 * caller's query, region and country (`narrowed`).
 */
import * as data from './atlasData';
import { agencyGroupName, groupAgencies, groupHome, type AgencyGroup } from '../shared/agencyGroups';
import { liveArchiveSlugsNow, recordingSlugsNow } from '../shared/liveAccess';
import { liveReader } from './liveData';
import { MCP_ANSWER_NOTES } from './answerNotes';

type Agency = Awaited<ReturnType<typeof data.availableAgencies>>[number];
type Narrow = (g: AgencyGroup<Agency>) => boolean;
export type Products = { live: boolean; history: boolean };

/** CIV-5488: the list asked for; both asked, both given, neither dropped. */
export async function productLists(all: readonly Agency[], narrowed: Narrow, { live, history }: Products) {
  const liveList = live ? await liveAgencyList(all.filter(a => liveArchiveSlugsNow().includes(a.slug)), narrowed) : null;
  const historyList = history ? await historyAgencyList(all, narrowed) : null;
  return liveList && historyList ? { live: liveList, history: historyList } : (liveList ?? historyList!);
}

/** CIV-5382 (stress3 W43): every History agency with its first and last year, from History's own years (network_history's). */
export async function historyAgencyList(all: readonly Agency[], narrowed: Narrow) {
  const years = await data.historyYearsOf(all.map(a => a.slug));
  const rows = groupAgencies(all.filter(a => years.has(a.slug))).filter(narrowed)
    .map(g => { const ys = g.members.flatMap(m => years.get(m.slug) ?? []); return { name: agencyGroupName(g, a => a.name), region: groupHome(g).region, first: Math.min(...ys), last: Math.max(...ys) }; })
    .sort((x, y) => x.name.localeCompare(y.name));
  return { historyAgencies: rows.length, agencies: rows.map(r => `${r.name} | ${r.region ?? ''} | ${r.first === r.last ? r.first : `${r.first}–${r.last}`}`), columns: 'name | region | first and last year History has', note: MCP_ANSWER_NOTES.historyList };
}

/**
 * CIV-5274: the agencies Live records (the caller passes those on LIVE_ARCHIVE_SLUGS, the list every Live tool checks), each
 * recording now or paused (RECORDING_SLUGS), with the first and last day of the recordings kept (Live's coverage, where this
 * server has it).
 */
export async function liveAgencyList(recorded: readonly Agency[], narrowed: Narrow) {
  const groups = groupAgencies(recorded).filter(narrowed);
  const cover = new Map(await Promise.all(groups.flatMap(g => g.members).map(async m => [m.slug, await liveReader().coverage(m.slug).catch(() => null)] as const)));
  const rows = groups.map(g => {
    const days = g.members.map(m => cover.get(m.slug)).filter(c => c?.firstDay && c.lastDay).map(c => [c!.firstDay!, c!.lastDay!] as const);
    const kept = days.length ? `${days.map(d => d[0]).sort()[0]} to ${days.map(d => d[1]).sort().at(-1)}` : 'no dates on this server';
    return { name: agencyGroupName(g, a => a.name), region: groupHome(g).region, status: g.members.some(m => recordingSlugsNow().includes(m.slug)) ? 'recording' : 'paused', kept };
  }).sort((x, y) => x.name.localeCompare(y.name));
  return { liveAgencies: rows.length, agencies: rows.map(r => `${r.name} | ${r.region ?? ''} | ${r.status} | ${r.kept}`), columns: 'name | region | recording now or paused | first and last day of the recordings Atlas keeps', note: MCP_ANSWER_NOTES.liveList };
}
