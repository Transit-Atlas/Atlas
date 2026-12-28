/**
 * CIV-4176: one generated internal list of every agency and route exception (Ryan, 2026-12-05: "like im primarily worried
 * about all these fixes becoming scattered nd decentralized and hard to keep track of").
 *
 * Config exceptions are the fix settings in config/agencies/{slug}.json (EXCEPTION_KINDS). Each entry's reason, issue
 * link and date come from the entry's own `reason`/`issue`/`date` fields, else the agency's `exceptionNotes[kind]`
 * (one note for a whole setting, e.g. 400 stop renames from one fix). Code exceptions are listed in codeExceptions.ts.
 * docs/data/AGENCY_EXCEPTIONS.md is generated from both (npm run build:agency-exceptions); check-agency-exceptions.ts
 * fails CI when it is stale, when a new exception has no reason, link and date, or when a config key is unclassified.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SHOWS_PLACES, agencyShowsValueOf, type ShowsSetting } from '../../shared/agencyShows.js';
import { markdownCell } from './markdownCell';

/** Every config key that records a fix for one agency, with the plain label the list uses. */
export const EXCEPTION_KINDS: Readonly<Record<string, string>> = {
  shows: 'Not shown everywhere',
  modeOverrides: 'Mode corrected',
  stopRenames: 'Stop renamed',
  routeRenames: 'Route renamed',
  headsignRenames: 'Headsign renamed',
  sameNameRoutes: 'Same-number routes told apart',
  routeSplits: 'Route split into lines',
  tripSplits: 'Trip split',
  joinSplitTripRoutes: 'Split trips joined',
  joinSplitTripWaits: 'Longer wait inside a joined trip',
  excludeRouteShortNames: 'Routes left out',
  shownUnder: 'Route shown under another agency that shares it',
  endDateWithoutRoutes: 'End date read without a route',
  excludeTripHeadsigns: 'Trips left out by headsign',
  onDemandRoutes: 'Routes read as on-demand',
  correctionNotices: 'Correction notice on cards',
  preprocess: 'Feed preprocessing fix',
  stopTimeFixes: 'Stop time corrected',
  calendarServiceRenames: 'Calendar row renamed',
  saturdayEntriesLeftOut: 'Entries left out on Saturday',
  stopCoordinateFixes: 'Stop position corrected',
  stopIdsFromCodes: 'Stop ids from stop codes',
  timezoneOverride: 'Time zone corrected',
  referenceDateFromRunDate: 'Reference date from the run date',
  headsignFromLastStop: 'Headsign from the last stop',
  headsignFromLongName: 'Headsign from the route\'s full name',
  keepBlankDirections: 'Trips with no direction left as the feed has them',
  headsignFromSameStops: 'Unnamed trips take the name of trips over the same stops',
  lastOpenStopNames: 'Destination skips a closed layover stop',
  directionHeadsigns: 'Direction headsign set',
  directionLabels: 'Direction labels set',
  directionRoutePairs: 'Direction route pairs',
  branchEnds: 'Branch end set',
  branchReadCorrections: 'Branch reading corrected',
  endSectionRows: 'End section read apart',
  endTailRows: 'End tail read apart',
  quietTails: 'Side stretch left out of the route figure',
  firstStopPeriods: 'Part of the day counted by first-stop departure',
  bareEndTimes: 'Stop card line keeps its wait without an end time',
  branchLinesUnderNoNumberTrunk: 'Branch lines under a no-number trunk',
  sharedLineNamesBranches: 'Shared stretch names its branches',
  directionsFromSigns: "Directions named from the buses' signs",
  unratedTieMoreTrips: 'Unrated tie goes to more trips',
  unratedPatternStopRoutes: 'Stops of patterns with too few trips to rate kept on the row',
  convergingOriginRows: 'Converging origins read together',
  fullRouteShapes: 'Full-route version under the short-turn cut-off read',
  originOwnTripRows: 'Origin read from its own trips',
  stopValuesOwnDestination: 'Stop card shows its own destination\'s wait',
  mainStretchByVisits: 'Main stretch by visits',
  refStopOverrides: 'Reference stop set',
  secondsRoutes: 'Seconds-precision routes',
  skipBlockTripHeadways: 'Block-trip headways skipped',
  anchorWeekWhenRoutesDrop: 'Anchor week read when the picked week drops routes',
  routeNumberFromLongName: 'Route number from long name',
  historyNameFromDesc: 'History name from description',
  historyKeepsExcludedRoutes: 'History keeps routes the map excludes',
  historyHiddenFigures: 'History figure hidden',
  mergeIdenticalShapeIds: 'Identical shapes merged',
  mergeEquivalentShapeVariants: 'Equivalent shape variants merged',
  mergeEquivalentShapeVariantsAllModes: 'Equivalent shape variants merged (all modes)',
  mergeEquivalentShapeVariantsRouteTypes: 'Equivalent shape variants merged (route types)',
  poolSingleTripShapes: 'Single-trip shapes pooled',
  keepLongShapeJumps: 'Long shape jumps kept',
  borrowedShapesArchive: 'Route lines kept from an older feed',
  skipClusteredJumpRepair: 'Clustered jump repair skipped',
  noFeedEnd: 'Feed with no end date accepted',
  noFeedEndFor: 'Feed with no end date accepted (one version)',
  nextServiceDatesSkipWeekendEvents: 'Weekend events skipped for service dates',
  expiredFeedPin: 'Expired feed pinned',
  manualFeedSource: 'Feed kept by hand',
  liveDeliveredNeedsTimedStop: 'Live: a trip counts as run only after a timed stop',
  liveTimetableStopCodes: "Live: stops keyed by the timetable's stop_code",
  liveRecordedFrom: 'Live: recordings before this date left out',
};

/** Config keys that describe or run an agency rather than fix it; listed so an unknown key fails the check. */
export const NON_EXCEPTION_KEYS: ReadonlySet<string> = new Set([
  'noFeedEndRolling', // CIV-5548: which kind of noFeedEnd (the exception itself), for the wording
  'slug', 'officialName', 'commonName', 'shortName', 'agencyName', 'agencyId', 'nameQualifier', 'labelPlace', 'pageSlug',
  'pageTitleQualifier', 'displayArea', 'searchAliases', 'fullNames', 'formerNames', 'formerSlugs', 'parentAgency', 'country', 'region',
  'cities', 'center', 'bbox', 'timezone', 'websiteUrl', 'fareUrl', 'dataLicense', 'gtfsFares', 'listingEndedOn',
  'feedUrl', 'mdbFeedUrl', 'ntdId', 'ntdIdMissing', 'historyMdbFeedIds', 'historyZipUrls', 'feedApiKeyEnvVar', 'feedApiKeyParam', 'supplementalFeedUrls', 'supplementalIdPrefixes',
  // Written by the feed refresh itself (pipeline/refresh/refreshAgency.ts), so they are feed state, not fixes.
  'heldFeedStart', 'refusedFeedSha256', 'refusedConfigKey', 'sameWeekDrop', 'refusedSince', 'replacedTimetableEnd', 'sameSeasonMatch', 'newPeriodMatch', 'calendarSwitchMatch', 'usualWeekAfterEnd',
  'nextServiceDatesFeedUrls', 'feedQuality', 'feedReviewStatus', 'reviewFeedVersion', 'pmtilesPending',
  'issueUrl', 'issueUrls', 'rolloutIssueUrl', 'internalNote', 'hiddenReason', 'overrideNote', 'overrideNoteRoutes', 'exceptionNotes',
  'feedObtainedAt', 'feedRefreshError', 'feedRefreshErrorAt', 'feedRefreshRetryCount', 'feedRefreshStatus', 'timetableChangedAt',
  'expiredFeedCheckCount', 'expiredFeedCheckExpiry', 'expiredFeedCheckSince', 'lastFeedCheckAt', 'lastFeedContentKey',
  'lastFeedExpiry', 'lastFeedSourceKind', 'lastFeedSourceUrl', 'lastFeedStart', 'lastServiceStart', 'lastFeedVersion', 'lastPeekedExpiry',
  'lastRawArchiveKey', 'lastRefreshedAt', 'lastServiceWeek', 'historyWaiting', 'lastProcessConfigKey', 'lastSupplementalFeeds', 'lastTimetableKey', 'otherAgencyIdRoutes', 'nextResumeDate', 'temporaryService', 'temporaryUntil',
]);

export interface ExceptionNote { reason?: string; issue?: string; date?: string }
export interface ConfigException {
  id: string; agency: string; kind: string; detail: string;
  reason: string | null; link: string | null; date: string | null;
}

const LINK_RE = /(CIV-\d+|RYN-\d+|https?:\/\/[^\s)"]+|#\d+)/;
const DATE_RE = /\b(20\d\d-\d\d-\d\d)\b/;
const NOTE_FIELDS = new Set(['reason', 'issue', 'issueUrl', 'date']);
const DETAIL_FIELDS = ['routeShortName', 'routeLongName', 'routeId', 'route', 'shortName', 'stopId', 'tripId', 'type', 'directionId', 'day', 'period', 'part', 'headsign', 'from', 'to'];

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
const hash = (v: unknown) => createHash('sha1').update(stable(v)).digest('hex').slice(0, 10);
const withoutNotes = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([f]) => !NOTE_FIELDS.has(f))) : v);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function detailOf(entry: unknown, key?: string): string {
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const o = entry as Record<string, unknown>;
    const parts = DETAIL_FIELDS.filter(f => o[f] != null && typeof o[f] !== 'object').map(f => `${f} ${String(o[f])}`);
    return short([key, ...parts].filter(Boolean).join(', ') || stable(withoutNotes(o)), 90);
  }
  if (entry === true) return key ?? '';
  return short([key, typeof entry === 'string' ? entry : stable(entry)].filter(Boolean).join(': '), 90);
}

/** The entries one config key holds: a list's items, an object's keys, or the one value. */
function entriesOf(value: unknown): Array<{ key?: string; entry: unknown }> {
  if (Array.isArray(value)) return value.map(entry => ({ entry }));
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([key, entry]) => ({ key, entry }));
  return [{ entry: value }];
}

/** Every exception in one agency config, with its reason, link and date where recorded. */
export function exceptionsOfAgency(config: Record<string, unknown>): ConfigException[] {
  const slug = String(config.slug);
  const notes = (config.exceptionNotes ?? {}) as Record<string, ExceptionNote>;
  const out: ConfigException[] = [];
  for (const kind of Object.keys(EXCEPTION_KINDS)) {
    // `shows` is an exception when any place (map, History, Live, the MCP...) doesn't show the agency publicly (the setting's own words, read by shared/agencyShows.ts).
    const hiddenPlaces = kind === 'shows' ? SHOWS_PLACES.filter(p => agencyShowsValueOf({ slug, shows: config.shows as ShowsSetting | undefined }, p) !== 'public') : [];
    const value = kind === 'shows' ? (hiddenPlaces.length ? true : null) : config[kind];
    if (value == null || value === false) continue;
    const list = entriesOf(value);
    for (const { key, entry } of list) {
      const own = (entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {}) as Record<string, unknown>;
      const note = notes[kind] ?? {};
      // A hidden agency's reason is its hiddenReason, else its internal note (CIV-1060), which often names the issue and date.
      const internal = kind === 'shows' ? text(config.internalNote) : null;
      const reason = text(own.reason) ?? text(note.reason) ?? (kind === 'shows' ? text(config.hiddenReason) ?? internal : null);
      const linkText = text(own.issue) ?? text(own.issueUrl) ?? text(note.issue) ?? internal ?? text(own.reason);
      const dateText = text(own.date) ?? text(note.date) ?? internal ?? text(own.reason);
      out.push({
        // Stable while a reason, link or date is added to the entry, so a baseline entry being completed just leaves the baseline.
        id: !Array.isArray(value) && !key ? `${slug}/${kind}` : `${slug}/${kind}/${key ?? hash(withoutNotes(entry))}`,
        agency: slug, kind, detail: kind === 'shows' ? short(hiddenPlaces.map(p => `${p} ${agencyShowsValueOf({ slug, shows: config.shows as ShowsSetting | undefined }, p)}`).join(', '), 90) : detailOf(entry, key),
        reason, link: linkText?.match(LINK_RE)?.[1] ?? null, date: dateText?.match(DATE_RE)?.[1] ?? null,
      });
    }
  }
  return out;
}

/** Every agency config under `dir` (order.json aside), by slug. */
export function readAgencyConfigs(dir: string): Array<Record<string, unknown>> {
  return readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json').sort()
    .map(f => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as Record<string, unknown>);
}

/** Config keys that are neither an exception kind nor a known non-exception key, as "slug: key". */
export function unclassifiedKeys(configs: ReadonlyArray<Record<string, unknown>>): string[] {
  return configs.flatMap(c => Object.keys(c).filter(k => !(k in EXCEPTION_KINDS) && !NON_EXCEPTION_KEYS.has(k)).map(k => `${String(c.slug)}: ${k}`));
}

export const isComplete = (e: Pick<ConfigException, 'reason' | 'link' | 'date'>) => !!(e.reason && e.link && e.date);

// ---- Code: agency slugs named in non-test source ----

const CODE_DIRS = ['pipeline', 'shared', 'src', 'mcp', 'scripts', 'api', 'local-api', 'workers'];
const SLUG_LITERAL = /['"`]([a-z0-9][a-z0-9-]*)(?:::[^'"`\n]*)?['"`]/g;
const SKIP_PATH = /(^|\/)(node_modules|__tests__|data)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/;

/** Each non-test source file under `root` that names an agency slug as a string literal, with the slugs it names. */
export function scanAgencySlugs(root: string, slugs: ReadonlySet<string>, ignore: ReadonlySet<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (rel: string) => {
    for (const d of readdirSync(resolve(root, rel), { withFileTypes: true })) {
      const p = `${rel}/${d.name}`;
      if (SKIP_PATH.test(p) || p === 'scripts/audit/codeExceptions.ts') continue; // the list itself names every agency
      if (d.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|js)$/.test(d.name)) {
        const found = new Set<string>();
        for (const m of readFileSync(resolve(root, p), 'utf8').matchAll(SLUG_LITERAL)) if (m[1].length > 2 && slugs.has(m[1]) && !ignore.has(m[1])) found.add(m[1]);
        if (found.size) out.set(p, [...found].sort());
      }
    }
  };
  for (const d of CODE_DIRS) { try { walk(d); } catch { /* a directory this checkout doesn't have */ } }
  return out;
}

// ---- The generated list ----

// A markdown table cell: a backslash is escaped first, so an escaped pipe can't be undone by one already in the text (CIV-4262).
const cell = (s: string | null) => (s ? markdownCell(s).replace(/\s+/g, ' ').trim() : '—');

export interface CodeExceptionRow { file: string; agency: string; what: string; reason: string; link: string | null; date: string | null }

/** docs/data/AGENCY_EXCEPTIONS.md: every config and code exception, by kind, with reason, link and date. */
export function renderExceptionsDoc(config: readonly ConfigException[], code: readonly CodeExceptionRow[]): string {
  const kinds = Object.keys(EXCEPTION_KINDS).filter(k => config.some(e => e.kind === k));
  const count = (list: readonly ConfigException[], f: (e: ConfigException) => unknown) => list.filter(f).length;
  const lines = [
    '# Agency exceptions',
    '',
    '<!-- Generated by `npm run build:agency-exceptions` from config/agencies/*.json and scripts/audit/codeExceptions.ts. Do not edit by hand; CI fails when it is stale. -->',
    '',
    'Every fix Atlas applies to one agency or route, in one place (CIV-4176). Internal only. A new fix records a reason, an issue link and a date:',
    'in config, on the entry (`reason`, `issue`, `date`) or once for the whole setting in the agency\'s `exceptionNotes` (`{ "stopRenames": { "reason", "issue", "date" } }`);',
    'in code, in `scripts/audit/codeExceptions.ts`. Entries from before 2026-12-05 without them are a baseline that can only shrink.',
    '',
    `${config.length} config exceptions across ${new Set(config.map(e => e.agency)).size} agencies (${count(config, isComplete)} with reason, link and date); ${code.length} in code.`,
    '',
    '| Kind | Setting | Agencies | Entries | Reason | Link | Date |',
    '|---|---|---|---|---|---|---|',
    ...kinds.map(k => { const l = config.filter(e => e.kind === k); return `| ${EXCEPTION_KINDS[k]} | \`${k}\` | ${new Set(l.map(e => e.agency)).size} | ${l.length} | ${count(l, e => e.reason)} | ${count(l, e => e.link)} | ${count(l, e => e.date)} |`; }),
    '',
    '## In code',
    '',
    '| Agency | File | What | Reason | Link | Date |',
    '|---|---|---|---|---|---|',
    ...code.map(c => `| ${c.agency} | \`${c.file}\` | ${cell(c.what)} | ${cell(c.reason)} | ${cell(c.link)} | ${cell(c.date)} |`),
  ];
  for (const k of kinds) {
    lines.push('', `## ${EXCEPTION_KINDS[k]} (\`${k}\`)`, '', '| Agency | Entry | Reason | Link | Date |', '|---|---|---|---|---|');
    for (const e of config.filter(x => x.kind === k)) lines.push(`| ${e.agency} | ${cell(e.detail)} | ${cell(e.reason && (e.reason.length > 160 ? `${e.reason.slice(0, 159)}…` : e.reason))} | ${cell(e.link)} | ${cell(e.date)} |`);
  }
  return `${lines.join('\n')}\n`;
}

// ---- The check ----

export interface Baseline { config: string[]; code: string[] }
export const codeId = (c: { file: string; agency: string }) => `${c.file}|${c.agency}`;

/**
 * What the check reports, given the configs, the code scan and the baseline: unclassified config keys, new config
 * exceptions without reason, link and date, code files naming an agency that is neither a listed fix nor a list file,
 * listed code fixes without them, and baseline entries that no longer need it (the baseline only shrinks).
 */
export function exceptionProblems(input: {
  configs: ReadonlyArray<Record<string, unknown>>; scan: ReadonlyMap<string, readonly string[]>;
  code: readonly CodeExceptionRow[]; listFiles: ReadonlySet<string>; baseline: Baseline;
}): string[] {
  const { configs, scan, code, listFiles, baseline } = input;
  const problems = unclassifiedKeys(configs).map(k => `config key not classified (add it to EXCEPTION_KINDS or NON_EXCEPTION_KEYS in scripts/audit/agencyExceptions.ts): ${k}`);
  const entries = configs.flatMap(exceptionsOfAgency);
  const base = new Set(baseline.config), codeBase = new Set(baseline.code);
  const incomplete = new Set(entries.filter(e => !isComplete(e)).map(e => e.id));
  for (const e of entries) if (!isComplete(e) && !base.has(e.id)) problems.push(`config exception without reason, link and date: ${e.id} (add them on the entry or in exceptionNotes.${e.kind})`);
  for (const id of base) if (!incomplete.has(id)) problems.push(`baseline entry no longer needed (run npm run build:agency-exceptions): ${id}`);
  const listed = new Set(code.map(codeId));
  const open = new Set<string>();
  for (const [file, agencies] of scan) {
    if (listFiles.has(file)) continue;
    for (const agency of agencies) {
      const id = codeId({ file, agency });
      if (listed.has(id)) continue;
      open.add(id);
      if (!codeBase.has(id)) problems.push(`code names agency "${agency}" in ${file}: add it to CODE_EXCEPTIONS (reason, link, date) or, for a file that lists agencies by design, AGENCY_LIST_FILES (scripts/audit/codeExceptions.ts)`);
    }
  }
  for (const c of code) if (!isComplete(c)) { open.add(codeId(c)); if (!codeBase.has(codeId(c))) problems.push(`code exception without reason, link and date: ${codeId(c)}`); }
  for (const id of codeBase) if (!open.has(id)) problems.push(`baseline entry no longer needed (run npm run build:agency-exceptions): ${id}`);
  return problems;
}
