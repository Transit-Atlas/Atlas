/**
 * CIV-3021 (#1855; Ryan, 2026-11-26, option 1: "A hand-checked TTC rename list, which also fixes TMU/Cedarvale"): an
 * agency's hand-checked stop renames (config stopRenames). Each entry names one stop and the exact name the feed gives it;
 * the stop takes the new name only while the feed still says `from`, so a feed that fixes or changes the name is left as
 * published. One rule for the schedule pipeline (pipeline/transforms/stop-renames.ts) and Atlas Live's builder (CIV-5276).
 */
export interface StopRename {
  stopId: string;
  /** The feed's stop_name, exactly. */
  from: string;
  to: string;
}

/**
 * The stop's name after its rename: `to` while the feed still names it `from`; otherwise the feed's own name. `stopIds`: the
 * ids the stop goes by in this feed. Live's TTC timetable (BusTime) gives the map's stop_id as stop_code (stop 15348 is
 * stop_id 17662 there), so Live passes both; the exact `from` name keeps any other stop from matching.
 */
export function renamedStopName(stopIds: string | readonly (string | undefined)[], feedName: string, renames: ReadonlyMap<string, StopRename>): string {
  for (const id of typeof stopIds === 'string' ? [stopIds] : stopIds) {
    const r = id ? renames.get(id) : undefined;
    if (r && feedName === r.from) return r.to;
  }
  return feedName;
}

/** The renames by stop id. */
export const renamesById = (renames: readonly StopRename[] | undefined): Map<string, StopRename> => new Map((renames ?? []).map(r => [r.stopId, r]));
