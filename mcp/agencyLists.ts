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
/** Which lists were asked for, whether each feed of a parent is asked for too (include_parts), and whether a place, region, country or name narrows them. */
export type Products = { live: boolean; history: boolean; parts: boolean; some: boolean };

/** Near a place: each agency's distance and its place in the nearest-first order, by feed, and the words for its column. */
export type Near = { at: ReadonlyMap<string, { km: number; order: number }>; column: string };
type Row = { name: string; region?: string | null; figures: string; members: readonly Agency[] };

/** A list's rows and columns: by name, or near a place nearest first with each distance, as the plain near list gives them. */
function listed(rows: readonly Row[], figures: string, near?: Near) {
  const at = (r: Row) => r.members.map(m => near?.at.get(m.slug)).find(x => x != null);
  const sorted = [...rows].sort((x, y) => (at(x)?.order ?? 0) - (at(y)?.order ?? 0) || x.name.localeCompare(y.name));
  return {
    agencies: sorted.map(r => `${r.name} | ${r.region ?? ''} | ${near ? `${at(r)!.km} km | ` : ''}${r.figures}`),
    columns: `name | region | ${near ? `${near.column} | ` : ''}${figures}`,
  };
}

/** CIV-5488: the list asked for; both asked, both given, neither dropped. */
export async function productLists(all: readonly Agency[], narrowed: Narrow, { live, history, parts, some }: Products, near?: Near) {
  const liveList = live ? await liveAgencyList(all.filter(a => liveArchiveSlugsNow().includes(a.slug)), narrowed, parts, some, near) : null;
  const historyList = history ? await historyAgencyList(all, narrowed, parts, some, near) : null;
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
export async function historyAgencyList(all: readonly Agency[], narrowed: Narrow, withParts = false, some = false, near?: Near) {
  const years = await data.historyYearsOf(all.map(a => a.slug));
  const groups = groupAgencies(all.filter(a => years.has(a.slug))).filter(narrowed);
  const span = (members: readonly Agency[]) => {
    const ys = members.flatMap(m => years.get(m.slug) ?? []), first = Math.min(...ys), last = Math.max(...ys);
    return first === last ? `${first}` : `${first}–${last}`;
  };
  const rows = groups.map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region, figures: span(g.members), members: g.members }));
  return { historyAgencies: rows.length, ...listed(rows, HISTORY_FIGURES, near), ...partsOf(groups, withParts, HISTORY_FIGURES, m => span([m])), note: MCP_ANSWER_NOTES.historyList(some) };
}

/**
 * CIV-5274: the agencies Live records (the caller passes those on LIVE_ARCHIVE_SLUGS, the list every Live tool checks), each
 * recording now or paused (RECORDING_SLUGS), with the first and last day of the recordings kept (Live's coverage, where this
 * server has it).
 */
export async function liveAgencyList(recorded: readonly Agency[], narrowed: Narrow, withParts = false, some = false, near?: Near) {
  const groups = groupAgencies(recorded).filter(narrowed);
  const cover = new Map(await Promise.all(groups.flatMap(g => g.members).map(async m => [m.slug, await liveReader().coverage(m.slug).catch(() => null)] as const)));
  const figures = (members: readonly Agency[]) => {
    const days = members.map(m => cover.get(m.slug)).filter(c => c?.firstDay && c.lastDay).map(c => [c!.firstDay!, c!.lastDay!] as const);
    const kept = days.length ? `${days.map(d => d[0]).sort()[0]} to ${days.map(d => d[1]).sort().at(-1)}` : 'no dates on this server';
    return `${members.some(m => recordingSlugsNow().includes(m.slug)) ? 'recording' : 'paused'} | ${kept}`;
  };
  const rows = groups.map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region, figures: figures(g.members), members: g.members }));
  return { liveAgencies: rows.length, ...listed(rows, LIVE_FIGURES, near), ...partsOf(groups, withParts, LIVE_FIGURES, m => figures([m])), note: MCP_ANSWER_NOTES.liveList(some) };
}
