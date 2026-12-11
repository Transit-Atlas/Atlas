/**
 * Atlas Studio's words, in one place (CIV-1801), as Live's are in liveWording.ts: the map page (STUDIO_MAP_TEXT), the
 * schedule changes (STUDIO_CHANGES_TEXT) and Fleet's network view. Every string is Ryan's
 * word-for-word OK or waiting on it; the CIV-1774 style guard keeps labels out of the components.
 */
import { clockTime } from './timeText';
import { noDataText } from './noDataText';
import { plural } from './overflowText';
import { countText } from './numberText';
import { PERIOD_IN_SENTENCE } from './periodWords';
import type { PeriodKey } from './rules/periods';
import { PAGE_NAMES } from './pageNames';
import { agencyNames, fitAgencyName, type AgencyNameInput } from './agencyName';
import { vehiclesWord } from './modeVehicles';
import { agencyInSentence } from './agencyArticle';

/** "Routes": the route list's heading on the map page and the group's routes row on Fleet (PAGE_NAMES.studioVehicles). */
const ROUTES = 'Routes';

/** The page menu's entries (CIV-1828): Live (Ryan and Strategy, 2026-11-17), and Fleet, from PAGE_NAMES (CIV-4528). */
export const STUDIO_PAGE_NAMES = { live: 'Live', fleet: PAGE_NAMES.studioVehicles, schedules: PAGE_NAMES.studioSchedules } as const;

/**
 * A Studio page with no data for the chosen agency (CIV-2054, Ryan's wording for Live): "No Live data for Guelph Transit yet.",
 * then "Live has:" over the agencies it does have. Fleet and Schedules read the same way with their own page name.
 */
export const studioNoPageDataText = (page: string, agency: string) => `No ${page} data for ${agencyInSentence(agency)} yet.`;
export const studioPageHasText = (page: string) => `${page} has:`;

export const STUDIO_MAP_TEXT = {
  route: 'Route',
  allRoutes: 'All routes',
  routes: ROUTES,
  keyTitle: 'Frequency change',
  more: 'More often',
  less: 'Less often',
  same: 'No change',
  none: 'No frequency',
  dashed: 'Dashed: before the change',
} as const;

export const STUDIO_CHANGES_TEXT = {
  intro: (agency: string, day: string, before: string, after: string) => `How the ${agency} ${day} schedule changed between ${before} and ${after}.`,
  // CIV-2058 (Ryan, 2026-11-21: "If there's no earlier fall file, say on the page which two seasons are being compared"; the
  // manager, 2026-11-27: his words settle it; no colon, per his 2026-11-27 "I don't like the use of the : though", CIV-3115).
  seasons: (before: string, after: string) => `This compares a ${before} schedule with a ${after} one, because there’s no earlier ${after} schedule file.`,
  leftOut: (days: string, newer: boolean) => `${days} aren’t compared: the ${newer ? 'newer' : 'older'} schedule file’s calendar leaves out many of their trips.`,
  // The change list's group labels are map panel labels, so sentence case (docs/style/VISUAL.md Case; CIV-1922).
  frequencyTitle: 'Frequency or trips changed',
  hoursTitle: 'First or last trip or trip time changed',
  addedTitle: (n: number) => plural(n, 'Route added', 'Routes added'),
  removedTitle: (n: number) => plural(n, 'Route removed', 'Routes removed'),
  smallTitle: 'Small changes',
  smallIntro: 'Frequency or trip time moved by less than 5 min, first or last trip by less than 15 min, or trips by 1 or 2.',
  // Ryan (CIV-1806): "25 other routes didn't change", the agency's own count.
  unchangedCount: (n: number) => `${n} other ${plural(n, 'route')} didn’t change`,
  before: 'Before',
  after: 'After',
  trips: 'Trips',
  firstTrip: 'First trip',
  lastTrip: 'Last trip',
  tripTime: 'Trip time',
  /** CIV-5240 (Ryan, 2026-12-12, picked 1): the small line under a time of day's figure, "longest 51 min". */
  longest: (minutes: string) => `longest ${minutes}`,
  noData: noDataText('this agency'),
  /** The page has no data for the agency Studio is on: "No data for TTC yet." */
  noDataFor: noDataText,
  noDay: 'These two schedules couldn’t be compared.',
} as const;

/**
 * CIV-2182 proposals, PENDING RYAN'S OK (review page /_review/studio-redesign/): Fleet's change column, and the Schedules
 * list's heading for routes whose change is at another time of day.
 */
/**
 * Fleet's vehicles with no trip, and how many of them are parked at a garage (CIV-2990's count; CIV-3317, #2001: Ryan,
 * 2026-11-29, "right aligned"): two quiet rows, "not on a trip" and "at garages", each figure in the count column beside
 * "In service now"; the second only where some are at a garage.
 */
/**
 * CIV-4421: Fleet's per-mode table for an agency running more than one mode (rows are the shared mode labels, modeLabel). Its
 * in-service cell where the feed sends no positions for the mode (the TTC subway). Settled by Editorial under CIV-4304
 * (2026-12-12): "No live positions" is a label-like cell, so no full stop, and it stays true whether the feed never sends
 * the mode or has none on a trip now; the chart line keeps its colon as a label before its value (TEXT.md's exception).
 */
export const FLEET_MODE_TEXT = {
  noPositions: 'No live positions',
  /** The chart's line names the mode it follows (the first row, or the hovered one): "Subway/Metro: 79 trains at midday". */
  chartLine: (mode: string, line: string) => `${mode}: ${line}`,
} as const;

export const notOnTripRows = (noTrip: number, atGarage?: number): { key: string; label: string; n: number }[] =>
  [{ key: 'noTrip', label: 'not on a trip', n: noTrip }, ...(atGarage ? [{ key: 'atGarage', label: 'at garages', n: atGarage }] : [])];

/**
 * CIV-3763: Fleet's chart line for one hour of a hovered row, number first, as in the mock Ryan approved (round 4):
 * "230 not on a trip at 2 PM". With FLEET_HOUR_READOUT_DATE, the day it was read on would follow ("… on Dec 1, 2026"); that is
 * new wording, off until Ryan picks it (asked after the Worker deploy, 2026-12-02).
 */
export const FLEET_HOUR_READOUT_DATE = false;
export const fleetHourCountText = (count: number, rowLabel: string, hour: number, date?: string | null) =>
  `${countText(count)} ${rowLabel.replace(/ now$/, '').toLowerCase()} at ${clockTime((hour % 24) * 60)}${FLEET_HOUR_READOUT_DATE && date ? ` on ${date}` : ''}`;

/** Fleet's chart line for a time of day, number first: "1,790 buses at midday" (CIV-2182; CIV-3185, Ryan's pick A1, his example). */
export const fleetPeriodCountText = (period: PeriodKey, count: number, word: string) => `${countText(count)} ${word} ${PERIOD_IN_SENTENCE[period]}`;

export const STUDIO_REDESIGN_TEXT = {
  /**
   * Schedules "summary" design: one count per kind of impact across the whole day, each opening its routes. CIV-3175 (Ryan,
   * 2026-11-28: "group them into how they were impacted - improved, reduced, etc"; the names are his pick A1).
   */
  summary: { improved: (n: number) => `${n} improved`, reduced: (n: number) => `${n} reduced`, added: (n: number) => `${n} added`, removed: (n: number) => `${n} removed` },
  /** The bar's accessible name. */
  summaryLabel: 'Routes by change',
  /** Fleet "now" design (Ryan: "how many vehcles operating right now how many needed for scheduled service at now or x hour"). */
  scheduledNow: 'Scheduled now',
  /** Fleet "now" design: the sparkline of the vehicles the schedule needs in each time of day. */
  scheduledByPeriod: 'Scheduled, by time of day',
  /** Fleet's short caption in place of its intro sentence, "194 routes" (no date: Ryan, 2026-11-25, CIV-2182). */
  fleetCaption: (routes: number) => `${countText(routes)} ${plural(routes, 'route')}`,
  /** The way back from one kind's routes to the summary. */
  allChanges: 'All changes',
} as const;

/**
 * Fleet's one heading line (CIV-3319: Ryan, 2026-12-01, picked 1, "Vehicles — 194 routes"): the mode word, then the live
 * route count. It replaces the route-count caption, "Vehicles needed" and the chart's own heading. CIV-4420 (Editorial):
 * it names the agency it shows, "York Region Transit buses — 86 routes": the agency's name (fleetAgencyName), the mode
 * word in lower case, then the route count.
 */
export const fleetHeading = (agency: string, modes: readonly number[] | undefined, routes: number) =>
  `${agency} ${vehiclesWord(modes)} — ${STUDIO_REDESIGN_TEXT.fleetCaption(routes)}`;

/** CIV-4420: the name Fleet's heading gives: the agency's full name, or its short name where the full one runs past the one length rule. */
export const fleetAgencyName = (agency: AgencyNameInput): string => {
  const names = agencyNames(agency);
  return fitAgencyName(names.full, names.name).text;
};

/**
 * CIV-2016 (Ryan asked whether Fleet's vehicles needed is Atlas's figure or the agency's, since the TTC keeps spare trains):
 * it is Atlas's, worked out from the schedule (running time plus layover, rounded up), and spares are not in GTFS. One
 * line, shown under Fleet's figures and opening the MCP's buses_needed note, so both say the same thing.
 */
export const scheduledVehiclesNote = (word: string) => `Atlas counts these from the schedule, so they don’t include the agency’s spare ${word}.`;

/** Fleet's network view heading in sentence case: "Vehicles needed" (CIV-3056: Ryan, 2026-11-26, picked 1 on #1745). */
export const fleetNetworkTitle = (modes: readonly number[] | undefined) => `${vehiclesWord(modes).replace(/^\p{Ll}/u, c => c.toUpperCase())} needed`;

/**
 * Fleet's network table (CIV-2002: Ryan, "is this network-wide?"): the schedule's own row is "As scheduled". CIV-2198:
 * its "If every route ran" rows are gone (Ryan doesn't want them).
 */
export const fleetNetworkText = (modes: readonly number[] | undefined) => {
  const word = vehiclesWord(modes);
  // CIV-2056 (Ryan, 2026-11-21: "1" to adding "In service now" next to "As scheduled", Live cities only).
  // CIV-2939 (Ryan, 2026-11-25: "1", a quieter row for vehicles reporting a position with no trip; no note).
  return { asScheduled: 'As scheduled', inServiceNow: 'In service now', notOnTrip: 'Not on a trip', count: word.charAt(0).toUpperCase() + word.slice(1) };
};

/** A route's two end stops, "Downtown – Cambrai" (the Route row of the open route's table). Ryan's OK as is (CIV-1834, 2026-11-21: "1"). */
export const routeEndsText = (ends: readonly [string, string]) => `${ends[0]} – ${ends[1]}`;
