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
/** Which lists were asked for, and whether each feed of a parent is asked for too (include_parts). */
export type Products = { live: boolean; history: boolean; parts: boolean };

/** CIV-5488: the list asked for; both asked, both given, neither dropped. */
export async function productLists(all: readonly Agency[], narrowed: Narrow, { live, history, parts }: Products) {
  const liveList = live ? await liveAgencyList(all.filter(a => liveArchiveSlugsNow().includes(a.slug)), narrowed, parts) : null;
  const historyList = history ? await historyAgencyList(all, narrowed, parts) : null;
  return liveList && historyList ? { live: liveList, history: historyList } : (liveList ?? historyList!);
}

/** CIV-5488: include_parts on a product list: each parent's feeds on their own, each with what its row gives. */
function partsOf(groups: ReadonlyArray<AgencyGroup<Agency>>, asked: boolean, figures: string, rowOf: (m: Agency) => string) {
  const parts = asked ? Object.fromEntries(groups.filter(g => g.parent).map(g => [agencyGroupName(g, a => a.name), g.members.map(m => `${m.name} | ${rowOf(m)}`)])) : {};
  return Object.keys(parts).length ? { parts, partsColumns: `feed | ${figures}` } : {};
}

const HISTORY_FIGURES = 'first and last year History has';
const LIVE_FIGURES = 'recording now or paused | first and last day of the recordings Atlas keeps';

/** CIV-5382 (stress3 W43): every History agency with its first and last year, from History's own years (network_history's). */
export async function historyAgencyList(all: readonly Agency[], narrowed: Narrow, withParts = false) {
  const years = await data.historyYearsOf(all.map(a => a.slug));
  const groups = groupAgencies(all.filter(a => years.has(a.slug))).filter(narrowed);
  const span = (members: readonly Agency[]) => {
    const ys = members.flatMap(m => years.get(m.slug) ?? []), first = Math.min(...ys), last = Math.max(...ys);
    return first === last ? `${first}` : `${first}–${last}`;
  };
  const rows = groups.map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region, years: span(g.members) }))
    .sort((x, y) => x.name.localeCompare(y.name));
  return { historyAgencies: rows.length, agencies: rows.map(r => `${r.name} | ${r.region ?? ''} | ${r.years}`), columns: `name | region | ${HISTORY_FIGURES}`, ...partsOf(groups, withParts, HISTORY_FIGURES, m => span([m])), note: MCP_ANSWER_NOTES.historyList };
}

/**
 * CIV-5274: the agencies Live records (the caller passes those on LIVE_ARCHIVE_SLUGS, the list every Live tool checks), each
 * recording now or paused (RECORDING_SLUGS), with the first and last day of the recordings kept (Live's coverage, where this
 * server has it).
 */
export async function liveAgencyList(recorded: readonly Agency[], narrowed: Narrow, withParts = false) {
  const groups = groupAgencies(recorded).filter(narrowed);
  const cover = new Map(await Promise.all(groups.flatMap(g => g.members).map(async m => [m.slug, await liveReader().coverage(m.slug).catch(() => null)] as const)));
  const figures = (members: readonly Agency[]) => {
    const days = members.map(m => cover.get(m.slug)).filter(c => c?.firstDay && c.lastDay).map(c => [c!.firstDay!, c!.lastDay!] as const);
    const kept = days.length ? `${days.map(d => d[0]).sort()[0]} to ${days.map(d => d[1]).sort().at(-1)}` : 'no dates on this server';
    return `${members.some(m => recordingSlugsNow().includes(m.slug)) ? 'recording' : 'paused'} | ${kept}`;
  };
  const rows = groups.map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region, figures: figures(g.members) })).sort((x, y) => x.name.localeCompare(y.name));
  return { liveAgencies: rows.length, agencies: rows.map(r => `${r.name} | ${r.region ?? ''} | ${r.figures}`), columns: `name | region | ${LIVE_FIGURES}`, ...partsOf(groups, withParts, LIVE_FIGURES, m => figures([m])), note: MCP_ANSWER_NOTES.liveList };
}
