/**
 * CIV-4026: the feed-watch agent's evidence. For each agency the release gate (CIV-3979) held for a lost line, read the
 * new feed's own routes, trips and calendars for that line, so the agent explains the loss from the feed's facts and not
 * from memory. Everything here is plain code: Claude only reads what this file gathers.
 */
import JSZip from 'jszip';
import { agencySort, type GateFlag, type GateReport } from '../../../pipeline/releaseDiff.js';
import { parseCsv } from '../../../pipeline/parseGtfs.js';
import { classifyPauseVsLoss, laterServiceByRoute, type PauseVsLossResult } from '../../../pipeline/seasonalPause.js';
import { addDaysYmd } from '../../../pipeline/serviceDates.js';
import { CALENDAR_DAY_FIELDS } from '../../../shared/rules/days.js';

/** Gate flags that mean routes riders have now would be gone. */
export const DROP_FLAGS: ReadonlySet<GateFlag['flag']> = new Set(['line-lost', 'drop', 'empty', 'mode-lost']);

export interface WatchTarget {
  slug: string;
  /** The gate's sort for the agency: 'publisher' already gets the gate's own email issue (publisher-email-issues.ts). */
  sort: 'publisher' | 'ryan';
  /** Line ids from the gate's line-lost message (the gate lists at most 10). */
  lines: string[];
  flags: GateFlag[];
}

/** Agencies held (red, not allowed) for a drop-type flag, with the line ids the gate names. */
export function heldFeedTargets(report: Pick<GateReport, 'flags'>): WatchTarget[] {
  const slugs = [...new Set(report.flags.filter(f => f.level === 'red' && !f.allowed && DROP_FLAGS.has(f.flag)).map(f => f.slug))].sort();
  return slugs.map(slug => {
    const flags = report.flags.filter(f => f.slug === slug && f.level === 'red' && !f.allowed);
    const lostFlag = flags.find(f => f.flag === 'line-lost');
    return { slug, sort: agencySort(report.flags, slug) ?? 'ryan', lines: lostFlag ? lostLineIds(lostFlag.message) : [], flags };
  });
}

/**
 * Line ids from a line-lost message: "2 lines live has are gone, with no later service in this feed (A not in the feed;
 * B calendar "X" ended 20261201)". Each item is "<line> not in the feed", "<line> calendar "...", or (CIV-5675)
 * "<line> has no trips in the week read; runs again later in this feed, first on <date>" (CATA, CIV-5846).
 */
export function lostLineIds(message: string): string[] {
  const open = message.indexOf('(');
  const close = message.lastIndexOf(')');
  if (open < 0 || close <= open) return [];
  return message.slice(open + 1, close).split('; ')
    .map(item => /^(.+?) (?:not in the feed|calendar "|has no trips in the week read)/.exec(item)?.[1])
    .filter((line): line is string => !!line && line !== '...');
}

export interface ServiceEvidence {
  serviceId: string;
  trips: number;
  /** calendar.txt start/end (YYYYMMDD), null when the service has only calendar_dates. */
  start: string | null;
  end: string | null;
  /** Days of the week the calendar row runs, e.g. "Mon-Fri" letters "MTWTF--". */
  weekdays: string | null;
  /** calendar_dates additions on or after today, and the last added date. */
  addedFromToday: number;
  lastAdded: string | null;
  /** Every calendar_dates addition for the service (YYYYMMDD, sorted); CIV-5852 reads these for the tree. */
  addedDates: string[];
}

export interface LineEvidence {
  line: string;
  /** The routes.txt row the line matched (by route_id, then short name), or null when the feed has no such route. */
  route: { id: string; shortName: string; longName: string } | null;
  trips: number;
  services: ServiceEvidence[];
  /** CIV-5852: the pause-vs-loss tree's reading for this line, from the feed's own calendars and additions. */
  pauseLoss: PauseVsLossResult;
}

export interface FeedEvidence {
  feedStart: string | null;
  feedEnd: string | null;
  feedVersion: string | null;
  contact: string | null;
  lines: LineEvidence[];
}

export type Tables = Record<'routes' | 'trips' | 'calendar' | 'calendar_dates' | 'feed_info', Array<Record<string, string>>>;

const DAY_LETTERS = 'MTWTFSS';

/** The evidence for each lost line, from the feed's tables; today is the agency's YYYYMMDD. */
export function lineEvidence(tables: Tables, lines: readonly string[], today: string): FeedEvidence {
  const info = tables.feed_info[0] ?? {};
  const calendar = new Map(tables.calendar.map(c => [c.service_id, c]));
  const added = new Map<string, string[]>();
  for (const d of tables.calendar_dates) if (d.exception_type === '1') (added.get(d.service_id) ?? added.set(d.service_id, []).get(d.service_id)!).push(d.date);
  const rowFor = (line: string) => tables.routes.find(r => r.route_id === line) ?? tables.routes.find(r => r.route_short_name === line);
  // CIV-5852: the restart date the tree reads is the pipeline's own later-service date, read on the week from today.
  const weekDates = Array.from({ length: 7 }, (_, i) => addDaysYmd(today, i));
  const resuming = laterServiceByRoute({
    calendar: tables.calendar.map(c => ({
      service_id: c.service_id,
      monday: c.monday ?? '', tuesday: c.tuesday ?? '', wednesday: c.wednesday ?? '', thursday: c.thursday ?? '',
      friday: c.friday ?? '', saturday: c.saturday ?? '', sunday: c.sunday ?? '',
      start_date: c.start_date ?? '', end_date: c.end_date ?? '',
    })),
    calendarDates: tables.calendar_dates.map(d => ({ service_id: d.service_id, date: d.date, exception_type: d.exception_type })),
    trips: tables.trips.map(t => ({ route_id: t.route_id ?? '', service_id: t.service_id ?? '' })),
    weekDates,
  });
  return {
    feedStart: info.feed_start_date || null,
    feedEnd: info.feed_end_date || null,
    feedVersion: info.feed_version || null,
    contact: info.feed_contact_email || info.feed_contact_url || null,
    lines: lines.map(line => {
      const row = rowFor(line);
      if (!row) return { line, route: null, trips: 0, services: [], pauseLoss: classifyPauseVsLoss({ services: [], restartDate: null, hasLaterService: false }) };
      const trips = tables.trips.filter(t => t.route_id === row.route_id);
      const byService = new Map<string, number>();
      for (const t of trips) byService.set(t.service_id, (byService.get(t.service_id) ?? 0) + 1);
      const services = [...byService].sort(([a], [b]) => a.localeCompare(b)).map(([serviceId, count]): ServiceEvidence => {
        const cal = calendar.get(serviceId);
        const dates = (added.get(serviceId) ?? []).sort();
        return {
          serviceId,
          trips: count,
          start: cal?.start_date || null,
          end: cal?.end_date || null,
          weekdays: cal ? CALENDAR_DAY_FIELDS.map((d, i) => (cal[d] === '1' ? DAY_LETTERS[i] : '-')).join('') : null,
          addedFromToday: dates.filter(d => d >= today).length,
          lastAdded: dates.at(-1) ?? null,
          addedDates: dates,
        };
      });
      const restartDate = resuming[row.route_id] ?? null;
      const hasLaterService = restartDate != null || services.some(s => {
        if (s.addedFromToday > 0) return true;
        const cal = calendar.get(s.serviceId);
        return !!s.end && s.end >= today && !!cal && CALENDAR_DAY_FIELDS.some(d => cal[d] === '1');
      });
      const pauseLoss = classifyPauseVsLoss({
        services: services.map(s => ({
          serviceId: s.serviceId,
          startDate: s.start,
          endDate: s.end,
          runsWeekdays: !!calendar.get(s.serviceId) && CALENDAR_DAY_FIELDS.some(d => calendar.get(s.serviceId)![d] === '1'),
          addedDates: s.addedDates,
        })),
        restartDate,
        hasLaterService,
      });
      return { line, route: { id: row.route_id, shortName: row.route_short_name ?? '', longName: row.route_long_name ?? '' }, trips: trips.length, services, pauseLoss };
    }),
  };
}

/** The five tables lineEvidence reads, from a GTFS zip (files may sit in one folder inside it). */
export async function readTables(buf: Buffer): Promise<Tables> {
  const zip = await JSZip.loadAsync(buf);
  const read = async (name: string) => {
    const entry = zip.file(`${name}.txt`) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}.txt`) && !zip.files[f].dir) ?? '');
    return entry ? parseCsv<Record<string, string>>(await entry.async('text')) : [];
  };
  const [routes, trips, calendar, calendar_dates, feed_info] = await Promise.all(['routes', 'trips', 'calendar', 'calendar_dates', 'feed_info'].map(read));
  return { routes, trips, calendar, calendar_dates, feed_info };
}
