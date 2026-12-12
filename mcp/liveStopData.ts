/**
 * CIV-3233: where stop_now reads a stop's live arrivals: the Live stop card's own reader (atlas-live-read /live/stop,
 * shared/computeLiveStop.ts on the agency's trip updates), so the MCP and the card read one calculation. The hosted
 * Worker calls it through its service binding (useLiveStopFetch); the local server over HTTP.
 */
import type { LiveStopResult } from '../shared/computeLiveStop';
import { liveCloudServesVehicles } from '../shared/liveAccess';
import { liveCloudUrl, liveCloudVehiclesUrl } from '../shared/liveCloud';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let doFetch: Fetch = (url, init) => fetch(url, init);
/** The hosted Worker's binding to atlas-live-read (a Worker can't fetch another on workers.dev). */
export function useLiveStopFetch(f: Fetch): void { doFetch = f; }

/** What route_now reads of each vehicle the Live map draws (local-api/live-vehicles.ts, vehiclesFromRecords). */
/** CIV-4212: the Mac's reader of the recorder's snapshots, for agencies whose Live map shows on the Mac only (local-api fromRecorder). */
type LocalVehicles = (slug: string) => Promise<LiveMapVehicle[] | null>;
let localVehicles: LocalVehicles | null = null;
export function useLocalVehicles(f: LocalVehicles | null): void { localVehicles = f; }

export interface LiveMapVehicle { id: string; routeShortName?: string; vehicleLabel?: string | null; nextStop?: string | null; atStop?: boolean; tsEpoch?: number | null; directionId?: number | null }

/**
 * CIV-3242: an agency's vehicles as the Live map's markers and vehicle card read them (atlas-live-read /live/vehicles,
 * the recorder's newest snapshot), or null when the reader can't answer.
 */
export async function readLiveVehicles(slug: string): Promise<LiveMapVehicle[] | null> {
  // CIV-4212: an agency the public cloud reader refuses (Spokane) is read by the Mac's own reader, which only the local dev
  // MCP sets (mcp/atlas-mcp.ts); the hosted Worker never sets one, so it keeps refusing.
  if (localVehicles && !liveCloudServesVehicles(slug)) {
    try { return await localVehicles(slug); } catch { return null; }
  }
  try {
    const res = await doFetch(liveCloudVehiclesUrl(slug), { headers: { 'x-real-ip': 'atlas-studio-mcp' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { vehicles?: LiveMapVehicle[] };
    return Array.isArray(body.vehicles) ? body.vehicles : null;
  } catch { return null; }
}

/** One stop's live arrivals, as the card reads them, or null when the reader can't answer (no feed, unknown stop). */
export async function readLiveStop(slug: string, stopId: string): Promise<LiveStopResult | null> {
  try {
    // The reader limits calls per address; the MCP's own limits already apply, so it names itself.
    const res = await doFetch(liveCloudUrl('stop', { agency: slug, stop: stopId }), { headers: { 'x-real-ip': 'atlas-studio-mcp' } });
    return res.ok ? (await res.json()) as LiveStopResult : null;
  } catch { return null; }
}
