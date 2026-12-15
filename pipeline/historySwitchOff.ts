/**
 * CIV-6037: the saved schedules whose `reading: mainStretch` mark is false. The History re-read and backfill jobs ran without
 * ATLAS_HEADLINE_FROM_TRUNK, so they read each route by its slowest branch and marked the file as the current way.
 * config/history-switch-off-saves.json lists each with the hash of that body, so a file re-read or put back since is never
 * counted. build-history calls a listed file's figures read the older way, and the re-read may replace it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HISTORY_V2_READING_MAIN_STRETCH, type HistoryV2Sidecar } from '../shared/historyV2.js';
import { sha256 } from './historyPublishLib.js';

let listed: ReadonlySet<string> | undefined;

/** The hashes of the bodies written with the switch off. */
export function switchOffHashes(path = resolve('config/history-switch-off-saves.json')): ReadonlySet<string> {
  return new Set(Object.values((JSON.parse(readFileSync(path, 'utf8')) as { saves: Record<string, string> }).saves));
}

/** True only for a body that carries the main-stretch mark and wasn't written with the switch off. */
export function readByMainStretch(body: string, sidecar: Pick<HistoryV2Sidecar, 'reading'>, hashes: ReadonlySet<string> = (listed ??= switchOffHashes())): boolean {
  return sidecar.reading === HISTORY_V2_READING_MAIN_STRETCH && !hashes.has(sha256(body));
}
