/** Loads shared/liveAgencyConfig for a slug, with the timezone from config/agencies/<slug>.json (Node only). */
import type { StopRename } from '../../shared/stopRenames.js';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { liveAgencyConfig, type LiveAgencyConfig } from '../../shared/liveAgencyConfig.js';
import type { TrafficSignal } from '../../shared/liveStuck.js';

const CONFIG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'agencies');

export function loadLiveAgencyConfig(slug: string, configDir = CONFIG_DIR): LiveAgencyConfig {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`live agency: bad slug ${JSON.stringify(slug)}`);
  const path = join(configDir, `${slug}.json`);
  if (!existsSync(path)) throw new Error(`live agency ${slug}: no ${path}`);
  const agency = JSON.parse(readFileSync(path, 'utf8')) as { timezone?: string; liveRecordedFrom?: string; supplementalFeedUrls?: string[]; liveDeliveredNeedsTimedStop?: boolean; excludeTripHeadsigns?: string[]; liveTimetableStopCodes?: boolean };
  return liveAgencyConfig(slug, agency.timezone, { liveRecordedFrom: agency.liveRecordedFrom, supplementalFeedUrls: agency.supplementalFeedUrls, liveDeliveredNeedsTimedStop: agency.liveDeliveredNeedsTimedStop, excludeTripHeadsigns: agency.excludeTripHeadsigns, liveTimetableStopCodes: agency.liveTimetableStopCodes });
}

const SIGNALS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'live');

/** CIV-5276 (Atlas-Internal#1635): the agency's hand-checked stop renames (config stopRenames), for Live's stop names as the map's. */
export function loadStopRenames(slug: string, configDir = CONFIG_DIR): StopRename[] {
  const path = join(configDir, `${slug}.json`);
  if (!existsSync(path)) return [];
  return (JSON.parse(readFileSync(path, 'utf8')) as { stopRenames?: StopRename[] }).stopRenames ?? [];
}

/** CIV-4173: an agency's traffic signal file (scripts/live/live-traffic-signals.ts builds the TTC's): [lat, lon, name] each. */
export interface TrafficSignalFile {
  meta: { source: string; url: string; licence: string; downloaded: string; count: number };
  signals: [number, number, string][];
}

export const trafficSignalsPath = (slug: string, dir = SIGNALS_DIR) => join(dir, `${slug}-traffic-signals.json`);

/** The agency's traffic signals for the red-light tag, or null when it has no signal file (no tags). */
export function loadTrafficSignals(slug: string, dir = SIGNALS_DIR): TrafficSignal[] | null {
  const path = trafficSignalsPath(slug, dir);
  if (!existsSync(path)) return null;
  const file = JSON.parse(readFileSync(path, 'utf8')) as TrafficSignalFile;
  return file.signals.map(([lat, lon, name]) => ({ lat, lon, name }));
}
