/**
 * Types and small helpers for the Live route analysis (local proof of concept):
 * the analysis output's shape, time bands, sample minimums, rounding and stop names.
 */
import { shortStopName, tidyStopName } from './liveStopName.js';
import { LIVE_MIN_EVIDENCE_DAYS, LIVE_MIN_SAMPLE } from './rules/live.js';
import type { DaytimePeriodKey } from './rules/periods.js';
import type { HeadwayBandStat as ComputedHeadwayBandStat } from './segmentHeadways.js';
import type { SegmentBandStat } from './segmentStats.js';

export type SegmentBand = 'all' | DaytimePeriodKey;

/** A stop pair needs at least this many observed trips, over this many days, to be shown. */
export const MIN_SEGMENT_TRIPS = LIVE_MIN_SAMPLE;
export const MIN_DAYS = LIVE_MIN_EVIDENCE_DAYS;

/** CIV-5213: the analysis's own stat shapes, written once where they are computed. */
export type { SegmentBandStat };

type HeadwayPercentiles = 'gapP10Sec' | 'gapP90Sec' | 'scheduledP10Sec' | 'scheduledP90Sec';
/** As computed (segmentHeadways), with the 10th and 90th percentiles absent from older analysis files. */
export type HeadwayBandStat = Omit<ComputedHeadwayBandStat, HeadwayPercentiles> & Partial<Pick<ComputedHeadwayBandStat, HeadwayPercentiles>>;

export interface HeadwayStop {
  stopId: string;
  stopName: string;
  directionId: number;
  terminal?: boolean;
  bands: Partial<Record<string, HeadwayBandStat>>;
  coordinates: [number, number][];
}

export interface SegmentDelaySegment {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  directionId: number;
  terminal?: boolean;
  bands: Partial<Record<string, SegmentBandStat>>;
  coordinates: [number, number][];
}

export interface SegmentDelayData {
  agency: string;
  route: string;
  generatedAt: string;
  dates: string[];
  directionLabels?: Record<string, string>;
  observations: number;
  segments: SegmentDelaySegment[];
  /** CIV-1828: the stop pairs over the last LIVE_WINDOW_DAYS service dates, good days only; `dates` is the window, `goodDates` the days counted. Absent in older files. */
  recent?: { dates: string[]; goodDates: string[]; segments: SegmentDelaySegment[] };
  headways?: HeadwayStop[];
  v2?: { standingStill?: StandingStillStop[] };
}

export interface StandingStillStop {
  stopId: string;
  stopName: string;
  directionId: number;
  terminal?: boolean;
  scheduledTurnback?: boolean;
  nearCarhouse?: boolean;
  coordinates: [number, number][];
  bands: Partial<Record<string, { events: number; days: number; medianSec: number; totalMin: number }>>;
}

/** A stop needs this many stood-still events, on at least MIN_DAYS days, to be shown. */
export const MIN_STILL_EVENTS = 10;

export interface RankedStill {
  stop: StandingStillStop;
  events: number;
  days: number;
}

/** Stops where vehicles stood still 2+ min; planned turn-backs, terminals and carhouses left out. */
export function usableStandingStill(data: SegmentDelayData | null, band: SegmentBand): RankedStill[] {
  const out: RankedStill[] = [];
  for (const stop of data?.v2?.standingStill ?? []) {
    if (stop.terminal || stop.scheduledTurnback || stop.nearCarhouse) continue;
    const b = stop.bands[band];
    if (!b || b.events < MIN_STILL_EVENTS || b.days < MIN_DAYS) continue;
    out.push({ stop, events: b.events, days: b.days });
  }
  return out.sort((a, b) => b.events - a.events);
}

/** Nearest half minute: positions arrive about once a minute, so finer is false precision. */
export function halfMinutes(sec: number): number {
  return Math.round(sec / 30) / 2;
}

/** Half minutes rounded toward zero, for "at least" statements. */
export function halfMinutesDown(sec: number): number {
  return Math.sign(sec) * Math.floor(Math.abs(sec) / 30) / 2;
}

/** The one Live stop-name tidy (CIV-4004): shared/liveStopName.ts. */
export { tidyStopName } from './liveStopName.js';

/**
 * A Live line's stop: the street it runs along ("King St", what the shared stretch is named by) and its label, the
 * same short name the Live page's charts use (shortStopName, CIV-4004): "King St West at Spadina Ave West Side" gives
 * street "King St", cross "Spadina Ave".
 */
export function stopNameParts(name: string): { street: string; cross: string } {
  const tidy = tidyStopName(name);
  const street = tidy.split(' at ')[0].replace(/\s+(East|West|North|South)$/i, '').trim();
  return { street, cross: shortStopName(tidy) };
}

/**
 * CIV-1828: the figures Studio's Live page reads: the last LIVE_WINDOW_DAYS service dates ("Rolling 7 days only"), good
 * days only, with the left-out days named; an older file without them keeps every archived day and leaves none out.
 */
export function recentSegmentData(data: SegmentDelayData): SegmentDelayData & { leftOut: string[] } {
  if (!data.recent) return { ...data, leftOut: [] };
  const good = new Set(data.recent.goodDates);
  return { ...data, dates: data.recent.goodDates, segments: data.recent.segments, leftOut: data.recent.dates.filter(d => !good.has(d)) };
}
