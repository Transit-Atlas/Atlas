/**
 * CIV-4743: the stop card kind for compare-dry-runs.ts. No artifact stores stop-card rows: the app builds them in the
 * browser from the agency's route file and its stop-edges file when a card opens, so a change to how a stop card reads its rows
 * showed as 0 changes (CIV-4223 read 0 against 1,436 rows a local sweep found). Here each side's files go through that side's
 * own copy of the card code (the base checkout's, passed as --base-src; this checkout's for the change). A line whose figure,
 * words or label differ is a change; changes are grouped by route, day, period and destination, with the number of stops and
 * one example stop, so a change that moves thousands of stops stays readable. CIV-5703: a figure change counts under stop
 * figures (what its rows say); only a words-only change counts under stop cards.
 *
 * CIV-7684: every stop on the map is opened as a person opens it, by the page's own function (shared/stopCard.ts), and its
 * lines are the ones the page draws. This file chooses no stop, route or platform itself: its own choosing missed three kinds
 * of change (ids that share a number, a stop only a branch serves, a route with no value there). So a station's line counts
 * once on each of its platforms' cards, as it is seen. Read one agency at a time: another agency's routes at a shared hub
 * are read on that agency's own stops.
 *
 * CIV-6400: a route the card lists with no destination rows ("Irregular") is a row too, keyed under ROUTE_LIST_ROW.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TimePeriod } from '../../shared/cardTypes.js';
import { DAY_TYPES, type DayType } from '../../shared/rules/days.js';
import { PERIOD_KEYS } from '../../shared/rules/periods.js';
import type { AgencyStopEdges } from '../../shared/stopEdges.js';
import type { openStop, stopCardLines, stopCardReader } from '../../shared/stopCard.js';
import type { stopCardLineText } from '../../shared/stopCardLines.js';
import type { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize.js';

/** One checkout's stop-card code. */
export interface StopCardCode {
  open: typeof openStop;
  reader: typeof stopCardReader;
  lines: typeof stopCardLines;
  text: typeof stopCardLineText;
  normalize: typeof normalizeRouteFilterFeatures;
}

/** What compare-dry-runs reports per change (its Diff, without importing it back). */
export interface StopCardDiff { kind: 'stop cards' | 'stop figures'; slug: string; where: string; what: string; base: string; change: string }

/** Every period a stop card can be read for (the time menu's periods; "now" resolves to one of them). */
export const STOP_CARD_PERIODS: readonly TimePeriod[] = PERIOD_KEYS;

/**
 * CIV-6400: the destination a route-list row is keyed under. A route with trips at the stop in the period but no number has
 * no destination rows; the card lists it once, by route, with the route card's words ("Irregular"). Without it the compare
 * read such a route as "no row" (ABQ Ride 11 Saturday 6–9 AM at stop 1587), which looked like the card dropping the route.
 */
export const ROUTE_LIST_ROW = '(route list)';

/** A line as the card shows it: its label, its figure (none where words stand in its place) and its words in full. */
export interface StopCardRow {
  figure: number | null;
  words: string;
  label?: string;
  /** The stops this card reads, the opened one first, where it joins a station's platforms. */
  stops?: string[];
}

/** The card's "Shared stretch" line for one direction. */
export const SHARED_STRETCH_ROW = '(shared stretch)';

/**
 * One agency's stop-card rows: "<route>|<day>|<period>|<destination>" to each stop's row ("<stop>" to the row). Each side's
 * features are normalized with that side's code first, as the app does when it loads the file.
 */
export function stopCardRows(code: StopCardCode, slug: string, features: readonly GeoJSON.Feature[], edges: AgencyStopEdges | null): Map<string, Map<string, StopCardRow>> {
  const all = structuredClone(features) as GeoJSON.Feature[];
  code.normalize(all as never);
  // As the page's loader leaves them (useAgencyData).
  for (const f of all) f.properties = { ...f.properties, agencySlug: slug };
  const layers = { [slug]: { type: 'FeatureCollection' as const, features: all } };
  const out = new Map<string, Map<string, StopCardRow>>();
  const stopIds = new Set(all.flatMap(f => (f.geometry?.type === 'Point' && f.properties?.stopId != null ? [String(f.properties.stopId)] : [])));
  for (const id of stopIds) {
    const stop = code.open(layers, `${slug}::${id}`);
    if (!stop) continue;
    const read = code.reader(layers, stop, { [slug]: edges });
    const others = [...stop.cardSiblingIdsByAgency[slug] ?? []].map(String).filter(other => other !== id);
    const stops = others.length > 0 ? { stops: [id, ...others] } : {};
    for (const day of DAY_TYPES) for (const period of STOP_CARD_PERIODS) {
      // Two lines under one number and destination each keep a key of their own.
      const seen = new Map<string, number>();
      for (const { route, noNumber, lines } of code.lines(stop, read(day, period), period)) {
        const put = (head: string, row: StopCardRow) => {
          const line = `${route.shortName}|${day}|${period}|${head}`, nth = (seen.get(line) ?? 0) + 1;
          seen.set(line, nth);
          const key = nth > 1 ? `${line} (${nth})` : line;
          (out.get(key) ?? out.set(key, new Map()).get(key)!).set(id, { ...row, ...stops });
        };
        if (noNumber != null) put(ROUTE_LIST_ROW, { figure: null, words: noNumber });
        for (const line of lines) {
          put(line.kind === 'shared' ? `${SHARED_STRETCH_ROW} ${line.directionId}` : line.branch?.headsign ?? '(no destination)',
            { figure: line.limited ? null : line.headway, words: code.text(line), label: line.label });
        }
      }
    }
  }
  return out;
}

/** A row key's route, day, part of the day and destination. A route's number can hold a "|" of its own (YRT 098|099). */
export function stopRowKeyParts(key: string): [route: string, day: DayType, period: string, head: string] {
  const at = DAY_TYPES.map(day => ({ day, i: key.indexOf(`|${day}|`) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
  if (!at) throw new Error(`not a stop card row: ${key}`);
  const [period, ...head] = key.slice(at.i + at.day.length + 2).split('|');
  return [key.slice(0, at.i), at.day, period, head.join('|')];
}

/** A row as the card prints it, with its label where that is what changed. "blank" is a row with no words. */
const showRow = (r: StopCardRow | undefined, other: StopCardRow | undefined) => (!r ? 'no row' : `${other && other.label !== r.label ? `${r.label}: ` : ''}${r.words || 'blank'}`);

/** One agency's stop-card rows, base against change: per route, day, period and destination, the stops whose row changed. */
export function diffStopCards(slug: string, base: ReadonlyMap<string, ReadonlyMap<string, StopCardRow>>, change: ReadonlyMap<string, ReadonlyMap<string, StopCardRow>>): { diffs: StopCardDiff[]; rows: number } {
  const diffs: StopCardDiff[] = [];
  let rows = 0;
  for (const key of [...new Set([...base.keys(), ...change.keys()])].sort()) {
    const b = base.get(key) ?? new Map<string, StopCardRow>();
    const c = change.get(key) ?? new Map<string, StopCardRow>();
    let figure = 0;
    let words = 0;
    let figureExample: string | undefined;
    let wordsExample: string | undefined;
    for (const stop of [...new Set([...b.keys(), ...c.keys()])].sort()) {
      const x = b.get(stop);
      const y = c.get(stop);
      if (x && y && x.figure === y.figure && x.words === y.words && x.label === y.label) continue;
      if (x?.figure !== y?.figure) { figure++; figureExample ??= stop; }
      else { words++; wordsExample ??= stop; }
    }
    if (!figureExample && !wordsExample) continue;
    rows += figure + words;
    const [route, day, period, head] = stopRowKeyParts(key);
    const where = `${route} ${day} to ${head}, ${period}`;
    // CIV-5703: a figure change counts under stop figures, as its rows read; a words-only change stays stop cards.
    if (figureExample) diffs.push({ kind: 'stop figures', slug, where, what: `${figure} stop${figure === 1 ? '' : 's'} figure (e.g. stop ${figureExample})`, base: showRow(b.get(figureExample), c.get(figureExample)), change: showRow(c.get(figureExample), b.get(figureExample)) });
    if (wordsExample) diffs.push({ kind: 'stop cards', slug, where, what: `${words} stop${words === 1 ? '' : 's'} words only (e.g. stop ${wordsExample})`, base: showRow(b.get(wordsExample), c.get(wordsExample)), change: showRow(c.get(wordsExample), b.get(wordsExample)) });
  }
  return { diffs, rows };
}

/** A checkout's stop-card code: this one's, or (base side) the one under --base-src. */
export async function loadStopCardCode(srcDir?: string): Promise<StopCardCode> {
  const at = (file: string) => pathToFileURL(srcDir ? resolve(srcDir, file) : resolve(import.meta.dirname, '../..', file)).href;
  const from = async <T>(file: string) => await import(at(file)) as T;
  const card = await from<{ openStop: StopCardCode['open']; stopCardReader: StopCardCode['reader']; stopCardLines: StopCardCode['lines'] }>('shared/stopCard.ts').catch((e: Error) => {
    throw new Error(`${srcDir ?? 'this checkout'} can't open a stop card with its own code (shared/stopCard.ts, CIV-7684): merge main into it first. ${e.message}`);
  });
  const { stopCardLineText } = await from<{ stopCardLineText: StopCardCode['text'] }>('shared/stopCardLines.ts');
  const { normalizeRouteFilterFeatures: normalize } = await from<{ normalizeRouteFilterFeatures: StopCardCode['normalize'] }>('shared/routeFilterNormalize.ts');
  return { open: card.openStop, reader: card.stopCardReader, lines: card.stopCardLines, text: stopCardLineText, normalize };
}
