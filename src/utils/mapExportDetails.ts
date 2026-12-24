import type { Agency } from '../App';
import { agencyGroupName, groupAgencies } from '../../shared/agencyGroups';
import { shortDate } from '../../shared/dateText';
import { DEFAULT_EXPORT_TITLE, ZOOMED_OUT_NOTICE, MAP_KEY_NIGHT, MAP_KEY_PART_PERIOD } from '../../shared/noticeCopy';
import type { DayType } from '../../shared/dayTypes';
import type { TimePeriod } from '../hooks/useIntervalStats';
import { PERIOD_LABELS } from '../hooks/useIntervalStats';
import { FILTER_MODES } from '../../shared/modes';
import { joinList } from '../../shared/overflowText';
import { regionSlug } from '../../shared/pagePaths';
import { FREQUENT_GRADES, FREQUENT_WINDOW_LABELS, type FrequentServiceFrequency, type FrequentServiceWindow } from '../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE, NIGHT_GRADES, type NightServiceFrequency } from '../../shared/nightService';
import { withRouteWord } from '../../shared/format';
import { agencyNames } from '../../shared/agencyName';
import { agencyInSentence } from '../../shared/agencyArticle';
import { agencyCredits } from '../../shared/agencyCredits';
import { getHeadwayTiers, getNightServiceTierColor, getTierColor, headwayThresholdForZoom, type ColorVisionMode } from '../../shared/colors';
import { headwayBandLabel, headwayFilterCaption, headwayFilterLabel, headwayOrBetter, headwayTierLabel } from './headwayText';
import { NO_HEADWAY_LIMIT } from '../../shared/rules/limits';
import { PERIOD_WORD } from '../../shared/periodWords';

/** One entry in the exported image's colour key. */
export interface MapExportKeyItem {
  color: string;
  label: string;
  /** Set for a line the map draws faded: its own opacity. */
  opacity?: number;
}

/** Everything the exported image says about the view, all derived from the map's own state. */
export interface MapExportDetails {
  /** Place name, only when one city clearly fills the view (e.g. "Toronto"); otherwise null. */
  place: string | null;
  /** Large heading: the place when known, otherwise the view name. */
  title: string;
  /** Small label above the heading: the view name, only when the heading is a place. */
  eyebrow: string | null;
  /** Plain-language description lines, e.g. ["≤20 min · Saturday midday"]. */
  lines: string[];
  /** The selected route with its drawn colour, only when it is in the view. */
  route: { label: string; color: string } | null;
  key: MapExportKeyItem[];
  /** Small heading before the key, only where the colours need naming (fares). */
  keyTitle?: string;
  /** Citation line, e.g. "Schedules from TTC · updated Oct 9, 2026 · transitatlas.fyi". */
  citation: string;
  /** CIV-4490: the credits the agencies in view require, as the info panel and map pill show them; null where none does. */
  credits: string | null;
  /** Lowercase file name without special characters, e.g. "atlas-toronto-20min-saturday-midday.png". */
  filename: string;
}

/** Part of the map in CSS pixels ([[left, top], [right, bottom]]) that the image shows. */
export type MapExportBox = [[number, number], [number, number]];

export type MapExportView = 'frequency' | 'frequent-service' | 'night' | 'other';

export interface MapExportState {
  view: MapExportView;
  /** View name as the app shows it, from MAP_EXPORT_TITLES, e.g. "Transit frequency". */
  viewTitle: string;
  colorMode: ColorVisionMode;
  /** CIV-6343: the dark map, whose key takes its own Infrequent grey, as its lines do. */
  darkMap?: boolean;
  maxHeadway: number;
  day: DayType;
  period: TimePeriod;
  zoom: number;
  selectedModes?: Iterable<number>;
  query?: string;
  /** Display label of the selected route, only when it is drawn in the view. */
  routeLabel?: string | null;
  routeShortName?: string | null;
  /** Colour the selected route is drawn in. */
  routeColor?: string | null;
  /** How the map draws its part-of-the-time lines, when one is in the picture (CIV-4910). */
  fadedLine?: { color: string; opacity: number } | null;
  nightServiceFrequency?: NightServiceFrequency;
  frequentServiceDays?: DayType[];
  frequentServiceFrequency?: FrequentServiceFrequency;
  frequentServiceWindow?: FrequentServiceWindow;
  /** generatedAt of the verified data release the map is drawing, when one loaded. */
  releaseGeneratedAt?: string | null;
}

export interface RenderedRouteSample {
  agencySlug: string | null | undefined;
  /** Unique id of the route, used to weight agencies by how many routes they draw. */
  routeKey: string;
  /** Line colour as drawn, in any CSS hex form. */
  color: string | null;
}

/** The frequency chip's wording, with no limit as "All frequencies" (CIV-4611). */
export function describeHeadwayFilter(maxHeadway: number): string {
  return headwayFilterCaption(maxHeadway);
}

/** "Saturday midday", "Weekday AM peak", "Sunday, across the day". */
export function describeDayAndPeriod(day: DayType, period: TimePeriod): string {
  return period === 'all' ? `${day}, across the day` : `${day} ${PERIOD_WORD[period]}`;
}

/** The highest headway tier the map draws at this zoom (the app hides less frequent routes when zoomed out). */
function zoomCeiling(zoom: number): number {
  const ceiling = headwayThresholdForZoom(zoom);
  return ceiling >= NO_HEADWAY_LIMIT ? Infinity : ceiling;
}

function filterLine(state: MapExportState): string | null {
  switch (state.view) {
    case 'frequency': {
      const parts = [describeHeadwayFilter(state.maxHeadway), describeDayAndPeriod(state.day, state.period)];
      const modes = [...(state.selectedModes ?? [])];
      if (modes.length > 0) {
        const labels = FILTER_MODES.filter(mode => modes.includes(mode.id)).map(mode => mode.label);
        if (labels.length > 0) parts.push(joinList(labels));
      }
      return parts.join(' · ');
    }
    case 'frequent-service': {
      const days = state.frequentServiceDays?.length ? joinList(state.frequentServiceDays) : null;
      const window = state.frequentServiceWindow ? FREQUENT_WINDOW_LABELS[state.frequentServiceWindow] : null;
      return [
        state.frequentServiceFrequency ? headwayFilterLabel(state.frequentServiceFrequency) : null,
        days,
        window,
      ].filter(Boolean).join(' · ') || null;
    }
    case 'night':
      return state.nightServiceFrequency ? `${MAP_KEY_NIGHT} ${headwayOrBetter(state.nightServiceFrequency)}` : null;
    default:
      return null;
  }
}

/** Key candidates for the current view and colour mode, in display order. */
export function keyCandidates(state: Pick<MapExportState, 'view' | 'colorMode' | 'darkMap' | 'frequentServiceFrequency' | 'nightServiceFrequency'>): MapExportKeyItem[] {
  switch (state.view) {
    case 'frequency':
      return getHeadwayTiers(state.colorMode, state.darkMap).map(tier => ({ color: tier.color, label: tier.label }));
    case 'frequent-service':
      return state.frequentServiceFrequency === FREQUENT_GRADES[0]
        ? [{ color: getTierColor('15', state.colorMode), label: headwayTierLabel(FREQUENT_GRADES[0]) }]
        : [
          { color: getTierColor('15', state.colorMode), label: headwayTierLabel(FREQUENT_GRADES[0]) },
          { color: getTierColor('30', state.colorMode), label: headwayBandLabel(FREQUENT_GRADES[0] + 1, FREQUENT_GRADES[1]) },
        ];
    case 'night':
      // CIV-1329: one shade per night grade up to the one selected (30 darker, 90 lighter); only the drawn ones are kept.
      return NIGHT_GRADES
        .filter(grade => grade <= (state.nightServiceFrequency ?? DEFAULT_NIGHT_GRADE))
        .map(grade => ({ color: getNightServiceTierColor(grade, state.colorMode), label: headwayTierLabel(grade) }));
    default:
      return [];
  }
}

function normalizeHex(color: string): string {
  const value = color.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
  return value;
}

/** Only key entries whose colour is actually drawn on the map, in the app's own order. */
export function buildExportKey(candidates: MapExportKeyItem[], drawnColors: Iterable<string>): MapExportKeyItem[] {
  const drawn = new Set([...drawnColors].map(normalizeHex));
  const seen = new Set<string>();
  return candidates.filter(item => {
    const color = normalizeHex(item.color);
    if (!drawn.has(color) || seen.has(color)) return false;
    seen.add(color);
    return true;
  });
}

function agencyPlace(agency: Agency | undefined): string | null {
  if (!agency) return null;
  if (agency.displayArea) return agency.displayArea;
  // A place written in the agency's own name ("STM (Montréal)", "OC Transpo (Ottawa)") is the
  // most reliable label; the stop-density city can be a neighbourhood in large cities.
  const fromName = agencyNames(agency.name).card.secondary;
  if (fromName) return fromName;
  const city = agency.cities?.[0]?.split(',')[0]?.trim();
  return city || null;
}

/** Share of the drawn routes one place must have before the image is named after it. */
export const PLACE_DOMINANCE_SHARE = 0.7;

/**
 * Name the view only when one place clearly fills it: that place's agencies must draw at least
 * PLACE_DOMINANCE_SHARE of the routes in view. Otherwise return null and show no name, so the
 * image never names a place that could misdescribe the map.
 */
export function pickExportPlace(samples: RenderedRouteSample[], agencies: Agency[]): string | null {
  const routesBySlug = new Map<string, Set<string>>();
  for (const sample of samples) {
    if (!sample.agencySlug) continue;
    const routes = routesBySlug.get(sample.agencySlug) ?? new Set<string>();
    routes.add(sample.routeKey);
    routesBySlug.set(sample.agencySlug, routes);
  }
  if (routesBySlug.size === 0) return null;

  const bySlug = new Map(agencies.map(agency => [agency.slug, agency]));
  const placeCounts = new Map<string, number>();
  let total = 0;
  for (const [slug, routes] of routesBySlug) {
    // Routes from an agency with no known place still count toward the total, so they can
    // stop another place from looking dominant, but never name the view themselves.
    const place = agencyPlace(bySlug.get(slug));
    if (place) placeCounts.set(place, (placeCounts.get(place) ?? 0) + routes.size);
    total += routes.size;
  }
  const [top] = [...placeCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return top && top[1] / total >= PLACE_DOMINANCE_SHARE ? top[0] : null;
}

export function slugifyForFilename(text: string): string {
  return regionSlug(text.replace(/≤/g, ''));
}

function filenameParts(state: MapExportState, place: string | null): string[] {
  const parts = place ? ['atlas', place] : ['atlas'];
  switch (state.view) {
    case 'frequency':
      if (state.routeShortName) parts.push(`route ${state.routeShortName}`);
      parts.push(Number.isFinite(state.maxHeadway) ? `${state.maxHeadway}min` : 'all routes');
      parts.push(state.day, state.period === 'all' ? 'across the day' : PERIOD_LABELS[state.period]);
      break;
    case 'frequent-service':
      parts.push('frequent service');
      if (state.frequentServiceFrequency) parts.push(`${state.frequentServiceFrequency}min`);
      if (state.frequentServiceDays?.length) parts.push(...state.frequentServiceDays);
      if (state.frequentServiceWindow) parts.push(state.frequentServiceWindow);
      break;
    case 'night':
      parts.push('overnight service');
      if (state.nightServiceFrequency) parts.push(`${state.nightServiceFrequency}min`);
      break;
    default:
      parts.push(state.viewTitle);
  }
  return parts;
}

export function buildExportFilename(state: MapExportState, place: string | null): string {
  const slug = filenameParts(state, place).map(slugifyForFilename).filter(Boolean).join('-');
  return `${slug || 'atlas-map'}.png`;
}

export const MAP_EXPORT_SOURCE_SITE = 'transitatlas.fyi';

/** "2026-10-09" or "2026-10-09T12:00:00Z" -> "2026-10-09"; null when it is not a real date. */
function isoDay(value: string | null | undefined): string | null {
  const day = value?.trim().slice(0, 10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !shortDate(day)) return null;
  return day;
}

/**
 * Citation line for the exported image: whose schedules are drawn and how current it is.
 * Never guesses: a part is left out when the map cannot say it for certain.
 *
 * - Source: the agency's name when one agency draws every route, otherwise "N agencies".
 *   If any drawn route has no known agency, the count is left out.
 * - Date: when the data release the map is drawing was generated. An agency's own publish
 *   date is not used: an old date can read as an outdated schedule when it is still current.
 *   Left out when no release date is known.
 */
export function buildExportSourceLine(samples: RenderedRouteSample[], agencies: Agency[], releaseGeneratedAt?: string | null): string {
  const slugs = new Set<string>();
  let unknownAgency = false;
  for (const sample of samples) {
    if (sample.agencySlug) slugs.add(sample.agencySlug);
    else unknownAgency = true;
  }
  const bySlug = new Map(agencies.map(agency => [agency.slug, agency]));
  const inView = [...slugs].map(slug => bySlug.get(slug));
  if (inView.some(agency => !agency)) unknownAgency = true;
  const known = inView.filter((agency): agency is Agency => !!agency);

  // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds count as one agency.
  const entries = groupAgencies(known);
  let source = 'Transit schedules';
  if (!unknownAgency && entries.length === 1) source = `Schedules from ${agencyInSentence(agencyGroupName(entries[0], a => a.name))}`;
  else if (!unknownAgency && entries.length > 1) source = `Schedules from ${entries.length} agencies`;

  const day = isoDay(releaseGeneratedAt);

  const parts = [source];
  if (day) parts.push(`updated ${shortDate(day)}`);
  parts.push(MAP_EXPORT_SOURCE_SITE);
  return parts.join(' · ');
}

/**
 * CIV-4490 (Ryan: "for image export do the exports need to include credit to the agencies shown in the export that require
 * it", "Like in the actual exported pic i mean"): each required credit of the agencies drawn in the view, in the words the
 * info panel and the map's credit pill use (agencyCredits: the licence's own sentence, or the feed publisher's line), each
 * once, joined so the picture wraps between credits. Atlas's own credit is the citation's site and the brand line.
 */
export function buildExportCredits(samples: RenderedRouteSample[], agencies: Agency[]): string | null {
  const slugs = [...new Set(samples.map(sample => sample.agencySlug).filter((slug): slug is string => !!slug))];
  const texts = [...new Set(agencyCredits(agencies, slugs).map(credit => credit.text))];
  return texts.length ? texts.join(' · ') : null;
}

/** Describe the exported view: place, filter in plain words, colour key and file name. */
export function describeMapExport(state: MapExportState, samples: RenderedRouteSample[], agencies: Agency[]): MapExportDetails {
  const place = pickExportPlace(samples, agencies);
  const drawnColors = samples.map(sample => sample.color).filter((color): color is string => !!color);
  const key = buildExportKey(keyCandidates(state), drawnColors);
  if (state.fadedLine) key.push({ ...state.fadedLine, label: MAP_KEY_PART_PERIOD });

  const viewName = state.viewTitle || DEFAULT_EXPORT_TITLE;
  // With no clear place, the view name becomes the heading instead of a guessed place.
  const lines: string[] = [];
  const route = state.view === 'frequency' && state.routeLabel
    ? { label: withRouteWord(state.routeLabel), color: state.routeColor ?? '#71717a' }
    : null;
  const filter = filterLine(state);
  if (filter) lines.push(filter);
  if (state.view === 'frequency') {
    if (zoomCeiling(state.zoom) < state.maxHeadway) lines.push(ZOOMED_OUT_NOTICE);
    if (state.query?.trim()) lines.push(`Matching “${state.query.trim()}”`);
  }

  return {
    place,
    title: place ?? viewName,
    eyebrow: place ? viewName : null,
    lines,
    route,
    key,
    citation: buildExportSourceLine(samples, agencies, state.releaseGeneratedAt),
    credits: buildExportCredits(samples, agencies),
    filename: buildExportFilename(state, place),
  };
}
