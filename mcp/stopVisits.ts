import type { McpStop } from '../shared/mcpStore';
import { shardFor, type TimetableIndex } from '../shared/timetable';
import { currentStore } from './atlasData';
import { stopPlaceOf } from './oneWayStops';
import { MAX_SHARD_READS } from './tripData';

/** The stops' own visits in the timetable: each place to read once (`keys`), its visits, and the stops it stands for. Null past the shard-read limit. */
export async function stopVisits(slug: string, at: readonly McpStop[], allStops: readonly McpStop[], index: Pick<TimetableIndex, 'shards' | 'placeShards'>) {
  const store = currentStore(), places = [...new Set(at.map(stopPlaceOf))];
  const shards = [...new Set(places.map(p => shardFor(index, p)))];
  if (!places.length || shards.length > MAX_SHARD_READS) return null;
  const files = await Promise.all(shards.map(async n => [n, await store.timetableShard!(slug, n)] as const));
  const loaded = new Map(files.map(([n, shard]) => [n, shard ?? {}] as const));
  // CIV-4513 (#2315): where the station has several child stops, a matched stop reads its own visits (its bay or platform,
  // filed in the station's shard under its stop id), so Ossington's northbound Bay 2 never pools the southbound bays.
  const keyOf = (s: McpStop) => (s.parent && loaded.get(shardFor(index, s.parent))?.[s.id] ? s.id : stopPlaceOf(s));
  // CIV-5928 (Atlas-Internal#1786): where the station's stops are filed one by one, a stop with no visits of its own (OC Transpo's old
  // "HURDMAN D" id beside the one in use) has no departures; read as the whole station it counted the route a second time.
  const filedByStop = new Set(allStops.filter(s => s.parent && loaded.get(shardFor(index, s.parent))?.[s.id]).map(s => s.parent));
  const allKeys = [...new Set(at.filter(s => !s.parent || !filedByStop.has(s.parent) || keyOf(s) === s.id).map(keyOf))];
  // Atlas-Internal#2116: a station's own record holds its platforms' visits too (Sound Transit's Westlake: C03 beside 1108 and
  // 1121), so where a matched platform reads its own, the station's is left out, or every train counts twice.
  const readByPlatform = new Set(at.filter(s => s.parent && keyOf(s) === s.id).map(s => s.parent));
  const keys = allKeys.filter(k => !readByPlatform.has(k));
  const visitsAt = (k: string) => { const s = at.find(x => x.id === k && x.parent); return loaded.get(shardFor(index, s ? s.parent! : k))?.[k]; };
  return { keys, visitsAt, everyFileRead: files.every(([, shard]) => shard != null), stopsAt: (k: string) => at.filter(s => keyOf(s) === k || stopPlaceOf(s) === k) };
}
