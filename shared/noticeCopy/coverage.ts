import { AGENCY_COLUMN } from './learnMore';
import { plural } from '../overflowText';
import { PAGE_NAMES } from '../pageNames';

// ---- Coverage page (CIV-1871, local only; new UI text, waiting on Ryan's OK) ----

/**
 * The coverage table's column headings. Live, Studio and MCP are each one column that lists what applies as small tags
 * (Ryan: "one column for Live then have Recorded and or Real Time under it", "same with mcp"). Headings and tags are
 * suggestions until Ryan approves them.
 */
export const COVERAGE_COLUMNS = {
  agency: AGENCY_COLUMN,
  history: 'History',
  live: 'Live',
  studio: 'Studio',
  mcp: 'MCP',
} as const;

/** The History cell: the pill for agencies in public History (10 years or more), and the count for those with fewer archived years. */
export const COVERAGE_HISTORY = {
  public: '10+ years',
  years: (n: number) => (n === 1 ? '1 year' : `${n} years`),
  /**
   * CIV-5352: an agency whose History has a reading at every schedule change (the MBTA pilot), not one a year. Editorial's
   * words under the CIV-4304 rule, from Ryan's own for the pilot (2026-12-11: "every single schedule u know").
   */
  everySchedule: 'Every schedule',
  /** The pilot keeps every schedule only from its start year (HISTORY_EVERY_SCHEDULE_CHANGE.sinceYear); earlier years are one a year. */
  everyScheduleHover: (sinceYear: number) => `History has a reading for every schedule since ${sinceYear}, not one a year.`,
} as const;

/** What a Live cell lists, as small tags in the agencies-page style. */
/** CIV-2205: `lateness` is Ryan's word (2026-11-24, "add a 'Lateness' pill on the Status page under Live"). */
export const COVERAGE_LIVE_TAGS = { recorded: 'Recorded', realtime: 'Real-time', report: 'Report', lateness: 'Lateness' } as const;

/**
 * CIV-2173: the Live column's recording progress, days recorded against the minimum to be listed on Studio's Live page.
 * The label is Ryan's pick for its own column (CIV-4536, 2026-12-08: "1 but Live Days recorded or smth"), in sentence case.
 */
export const COVERAGE_LIVE_PROGRESS = {
  label: 'Live days recorded',
  days: (days: number, minDays: number) => (days < minDays ? `${days} of ${minDays} days` : `${days} ${plural(days, 'day')}`),
} as const;

/** Studio's apps in the Studio column, by their page names (CIV-4778: the tools are Schedules and Fleet, shared/pageNames.ts). */
export const COVERAGE_STUDIO_TAGS = { schedule: PAGE_NAMES.studioSchedules, vehicles: PAGE_NAMES.studioVehicles } as const;

/** What an MCP cell lists: Live, once the MCP answers Live questions (CIV-1993: nothing before then). Schedule answers are universal, so they aren't listed. */
export const COVERAGE_MCP_TAGS = {
  live: 'Live',
  // CIV-2121, Ryan: an agency the MCP leaves out for its data terms (its mcp setting is "nowhere"); the hover gives the reason (shared/rules/redistribution.ts).
  removed: 'Removed',
} as const;

export const COVERAGE_TEXT = {
  focusHeading: 'Focus Agencies',
  othersHeading: 'Other Agencies',
  factsFailed: 'The dev server didn’t list the Studio and Live files, so those columns are empty.',
} as const;

/** CIV-1890: the About menu inside Studio, in place of the public atlas's text. Ryan OK'd it as written on 2026-11-21: "1 for now" (provisional). */
export const STUDIO_ABOUT_LEAD = 'Studio is Atlas’s workspace for planners. See how routes ran against their schedule, how many vehicles a route needs, and what changed between schedules.';

/**
 * #1751 (Ryan, 2026-11-23, "Yes"): the info panel's Measurements page, under its Data heading, holds Live's definitions (the
 * bunching line and the grey-colour line, which were About's Live part); Live's Learn more opens it. "this notice isnt specific to
 * an error", so it is a page of its own, not an explainer.
 */
export const MEASUREMENTS_TITLE = 'Measurements';

export const LEARN_MORE_LABEL = 'Learn more';

/** The weekday-to-Sunday story's table columns (#1074; Ryan approved them with the page's words, 2026-11-22). Its agency column is AGENCY_COLUMN. */
export const FALLOFF_TABLE_COLUMNS = {
  when: 'When',
  all: 'All agencies',
  region: 'State or province',
  noSunday: 'No Sunday service',
  agencies: 'Agencies',
} as const;
