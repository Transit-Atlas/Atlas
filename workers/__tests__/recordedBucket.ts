/** A recorder's bucket for tests, as it is on each side of the switch to slot files (CIV-7607), and the clock set to either side. */
import { vi } from 'vitest';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../../shared/liveContract';
import { LIVE_SLOT_FILE_SPANS, SLOT_FILE_FOLDER, slotFile } from '../../shared/liveSlotFiles';
import { LIVE_V2_PREFIX } from '../../shared/liveSlots';

const SWITCH = LIVE_SLOT_FILE_SPANS[0].from;
/** For `it.each`: a time before the switch and one after it, with the folder the snapshots are read from then. */
export const EITHER_SIDE = [
  { side: 'before', sec: SWITCH - 3600, folder: 'ttc' },
  { side: 'after', sec: SWITCH + 3600, folder: SLOT_FILE_FOLDER },
] as const;
/** Sets the clock, which an answer read "now" depends on. The test calls `vi.useRealTimers()` afterwards. */
export const setClock = (sec: number) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(sec * 1000); };

/** Holds TTC's snapshot at every slot: a file per agency before the switch, a file per slot after it. `reads` collects the keys asked for. */
export function recordedBucket(network: object, reads: string[] = []) {
  return {
    get: async (key: string) => {
      reads.push(key);
      const [folder, , file] = key.replace(`${LIVE_V2_PREFIX}/`, '').split('/'), capturedAt = parseInt(file, 10);
      const after = capturedAt >= SWITCH;
      if (folder !== (after ? SLOT_FILE_FOLDER : 'ttc')) return null;
      const snap = new TextEncoder().encode(JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt, sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, tripsOk: true, headways: {}, records: [], network }));
      const bytes = after ? slotFile(capturedAt, new Map([['ttc', snap]]), []) : snap;
      return { arrayBuffer: async () => bytes.slice().buffer };
    },
  };
}
