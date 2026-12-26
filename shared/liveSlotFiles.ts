/**
 * CIV-7607: one file per slot for every agency on the cloud recorder. A file per agency per slot was about 42,000 R2 writes a
 * day, which alone passed the free million a month; this is 2,880. Each agency's snapshot is held as the same stored bytes it had
 * in a file of its own.
 *
 * Every reader still asks for an agency's snapshot by its own key (liveSlotKey): `throughSlotFiles` answers it from the slot's
 * file inside a LIVE_SLOT_FILE_SPANS span and from the agency's own file outside one, so no reader ever tries both. The one
 * exception is an agency the slot's file names as `late`: it answered after the file was written and has a file of its own.
 * One in `failed` gave nothing; one that answered with no vehicles is in the file like any other, with an empty snapshot.
 *
 * Format: "ALS1", a 4-byte big-endian header length, the header (JSON), then each agency's stored bytes in the header's order.
 */
import { HOUR_SEC, dayHours } from './liveArchivePack.js';
import { LIVE_V2_PREFIX, liveSlotKey } from './liveSlots.js';
import { hourTripsKey } from './liveTripsKeys.js';

/**
 * When the recordings are in slot files, in unix seconds. One start, at midnight UTC so no recording day is half and half. To go
 * back: give the open span a `to` far enough ahead for every Worker to deploy before it; what was recorded in between stays readable.
 */
export const LIVE_SLOT_FILE_SPANS: ReadonlyArray<{ from: number; to?: number }> = [{ from: Date.UTC(2026, 11, 27) / 1000 }];
/** Before the first span the recorder writes both kinds from this moment, so the two can be compared; readers use the old files. */
export const LIVE_SLOT_FILE_TRIAL_FROM = Date.UTC(2026, 11, 26, 17) / 1000;
/** A slot's file is written once every agency has answered, or this long after the slot (or after the run started, if that was later). */
export const LIVE_SLOT_FILE_WAIT_MS = 5_000;

export const inSlotFiles = (sec: number): boolean => LIVE_SLOT_FILE_SPANS.some(s => sec >= s.from && sec < (s.to ?? Infinity));
/** Whether the recorder writes the slot's file: in a span, or in the trial before the first. */
export const writesSlotFile = (sec: number): boolean => inSlotFiles(sec) || (sec >= LIVE_SLOT_FILE_TRIAL_FROM && sec < LIVE_SLOT_FILE_SPANS[0].from);

const utcDay = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
/** Under live/, so the raw recordings' rules (LIVE_RAW_PREFIXES) cover them; `all` and `days` are no agency's slug. */
export const slotFileKey = (slotSec: number): string => `${LIVE_V2_PREFIX}/all/${utcDay(slotSec)}/${slotSec}.bin`;
/** One UTC day's list of what was recorded, for every agency (dayListJson). */
export const dayListKey = (day: string): string => `${LIVE_V2_PREFIX}/days/${day}.json`;

const MAGIC = 'ALS1', HEAD = 8;
interface Header { slot: number; agencies: Array<[slug: string, bytes: number]>; late: string[]; failed: string[] }

export function slotFile(slot: number, bodies: ReadonlyMap<string, Uint8Array>, late: readonly string[], failed: readonly string[] = []): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify({ slot, agencies: [...bodies].map(([slug, b]) => [slug, b.length]), late: [...late], failed: [...failed] } satisfies Header));
  const out = new Uint8Array(HEAD + header.length + [...bodies.values()].reduce((n, b) => n + b.length, 0));
  out.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(4, header.length);
  out.set(header, HEAD);
  let at = HEAD + header.length;
  for (const b of bodies.values()) { out.set(b, at); at += b.length; }
  return out;
}

export interface SlotFile { slot: number; bodies: Map<string, Uint8Array>; late: string[]; failed: string[] }
/** A slot file's agencies. Throws on anything that is not a whole file. */
export function readSlotFile(file: Uint8Array): SlotFile {
  if (file.length < HEAD || new TextDecoder().decode(file.subarray(0, 4)) !== MAGIC) throw new Error('not a Live slot file');
  let at = HEAD + new DataView(file.buffer, file.byteOffset + 4, 4).getUint32(0);
  if (at > file.length) throw new Error('truncated Live slot file');
  const { slot, agencies, late, failed } = JSON.parse(new TextDecoder().decode(file.subarray(HEAD, at))) as Header;
  const bodies = new Map<string, Uint8Array>();
  for (const [slug, n] of agencies) { bodies.set(slug, file.subarray(at, at + n)); at += n; }
  if (at !== file.length) throw new Error('truncated Live slot file');
  return { slot, bodies, late, failed };
}

type Store = (key: string) => Promise<Uint8Array | string | null>;
const KEY = new RegExp(`^${LIVE_V2_PREFIX}/([^/]+)/\\d{4}-\\d{2}-\\d{2}/(\\d+)\\.json$`);
const wrapped = new WeakMap<Store, Store>();

/** The store with agencies' snapshot keys answered from slot files where those hold them; every other key as before. A slot asked for by several agencies at once is read once. */
export function throughSlotFiles(store: Store): Store {
  const made = wrapped.get(store);
  if (made) return made;
  const reading = new Map<string, Promise<SlotFile | null>>();
  const fileAt = (slot: number) => {
    const key = slotFileKey(slot);
    let file = reading.get(key);
    if (!file) {
      file = (async () => { const b = await store(key); return b == null ? null : readSlotFile(b as Uint8Array); })().finally(() => reading.delete(key));
      reading.set(key, file);
    }
    return file;
  };
  const through: Store = async key => {
    const m = KEY.exec(key);
    if (!m || !inSlotFiles(Number(m[2]))) return store(key);
    const file = await fileAt(Number(m[2])), body = file?.bodies.get(m[1]);
    // A copy, so keeping one agency's bytes doesn't keep the whole file in memory.
    return body ? body.slice() : file?.late.includes(m[1]) ? store(key) : null;
  };
  wrapped.set(store, through);
  return through;
}

/** What was recorded, as a folder listing gave it: the agency's key and its stored size. */
export interface RecordedSlot { key: string; size: number }
/** A slot and its snapshot's stored bytes: how an hour's file and a day's list hold it. */
export type SeenSlot = [slot: number, bytes: number];

export const dayListJson = (seen: ReadonlyMap<string, readonly SeenSlot[]>): string => JSON.stringify(Object.fromEntries(seen));

const json = async <T>(store: Store, key: string): Promise<T | null> => {
  const b = await store(key);
  return b == null ? null : JSON.parse(typeof b === 'string' ? b : new TextDecoder().decode(b)) as T;
};
/** The slots an agency's saved hour holds, or null when it has no saved hour (or one from before slot files). */
export const seenInHour = async (store: Store, slug: string, hour: number): Promise<SeenSlot[] | null> =>
  (await json<{ seen?: SeenSlot[] }>(store, hourTripsKey(slug, hour)))?.seen ?? null;

/**
 * An agency's recordings of one UTC day with their sizes, for the checks that list them (the silent-feed alert, the daily watch,
 * the MCP's day counts): its folder's listing, and for the part in slot files the day's list, or each saved hour until that is
 * written. An hour not saved yet (the one under way, and up to 20 minutes of the one before) is left out: `recentSlots` reads those.
 */
export async function recordedSlots(slug: string, day: string, list: (prefix: string) => Promise<RecordedSlot[]>, store: Store, days?: Map<string, Promise<Record<string, SeenSlot[]> | null>>): Promise<RecordedSlot[]> {
  const all24 = dayHours(day), hours = all24.filter(h => inSlotFiles(h) || inSlotFiles(h + HOUR_SEC - 1));
  // A listing is billed like a write: none for a day wholly in slot files, whose saved hours hold the late files too.
  const listed = all24.every(h => inSlotFiles(h) && inSlotFiles(h + HOUR_SEC - 1)) ? [] : await list(`${LIVE_V2_PREFIX}/${slug}/${day}/`);
  if (!hours.length) return listed;
  let whole = days?.get(day);
  if (!whole) { whole = json<Record<string, SeenSlot[]>>(store, dayListKey(day)); days?.set(day, whole); }
  const seen = (await whole)?.[slug] ?? (await Promise.all(hours.map(h => seenInHour(store, slug, h)))).flatMap(s => s ?? []);
  const all = new Map(listed.map(o => [o.key, o]));
  for (const [slot, size] of seen) all.set(liveSlotKey(slug, slot), { key: liveSlotKey(slug, slot), size });
  return [...all.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** The agencies' recordings at these slots from the slot files, and the own file of each agency one names as late; read a few at a time. */
export async function recentSlots(slots: readonly number[], store: Store): Promise<Map<string, RecordedSlot[]>> {
  const out = new Map<string, RecordedSlot[]>(), todo = slots.filter(inSlotFiles);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let slot = todo.pop(); slot != null; slot = todo.pop()) {
      const b = await store(slotFileKey(slot));
      if (b == null) continue;
      const { bodies, late } = readSlotFile(b as Uint8Array);
      for (const slug of late) { const own = await store(liveSlotKey(slug, slot)); if (own != null) bodies.set(slug, own as Uint8Array); }
      for (const [slug, body] of bodies) (out.get(slug) ?? out.set(slug, []).get(slug)!).push({ key: liveSlotKey(slug, slot), size: body.length });
    }
  }));
  return out;
}

/** The UTC days up to `nowSec` that slot files hold any of, oldest first. */
export function slotFileDays(nowSec: number): string[] {
  const days = new Set<string>();
  for (const s of LIVE_SLOT_FILE_SPANS) for (let t = s.from; t <= nowSec && t < (s.to ?? Infinity); t = (Math.floor(t / 86_400) + 1) * 86_400) days.add(utcDay(t));
  return [...days].sort();
}
