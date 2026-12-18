/**
 * Every period rule Atlas uses, in one place (rules audit 4.1, move 4): the six map periods and their minutes, the four
 * daytime periods, the sparkline hours, the grading windows, the headline windows, both night windows, the
 * frequent-service windows (the service day's end is shared/serviceDay.ts). Imports nothing, so any bundle, the pipeline and the scripts
 * can read it. A change to any value here is a methodology change and needs Ryan's word-for-word OK.
 */
export interface PeriodConfig<K extends string = string> {
  key: K;
  label: string;
  startHour: number;
  endHour: number;
}

export const TIME_PERIODS = [
  { key: 'amPeak',    label: 'AM peak',    startHour: 6,  endHour: 9  },
  { key: 'midday',    label: 'Midday',     startHour: 9,  endHour: 15 },
  { key: 'pmPeak',    label: 'PM peak',    startHour: 15, endHour: 19 },
  { key: 'evening',   label: 'Evening',    startHour: 19, endHour: 23 },
  { key: 'late',      label: 'Late',       startHour: 23, endHour: 26 },
  { key: 'overnight', label: 'Overnight',  startHour: 26, endHour: 30 },
] as const satisfies readonly PeriodConfig[];

export type PeriodKey = (typeof TIME_PERIODS)[number]['key'];

export const PERIOD_KEYS: PeriodKey[] = TIME_PERIODS.map(p => p.key);

/** Each period's window in minutes after midnight, [start, end), the unit the pipeline reads departures in (CIV-986). */
export const PERIOD_MINUTES = Object.fromEntries(
  TIME_PERIODS.map(p => [p.key, { start: p.startHour * 60, end: p.endHour * 60 }]),
) as Record<PeriodKey, { start: number; end: number }>;

/** Minutes in a day: a departure written at or past this belongs to the night after its service day. */
export const MINUTES_PER_DAY = 1440;

/**
 * #718: early trips (all before the AM peak) that follow a night's last departure within this many minutes are that
 * night's after-midnight tail, not the next day's start. Read by the pipeline (previousNightTailDays) and by the MCP's
 * first trip from the timetable (CIV-3629).
 */
export const PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN = 90;

/** The day's times before midnight, moved to the following night (02:00 read as 26:00). */
export const asNextNight = (times: readonly number[]): number[] =>
  times.filter(t => t < MINUTES_PER_DAY).map(t => t + MINUTES_PER_DAY);

export const PERIOD_LABELS: Record<PeriodKey, string> = Object.fromEntries(
  TIME_PERIODS.map(p => [p.key, p.label]),
) as Record<PeriodKey, string>;

/** Map clock/sparkline hour to GTFS extended hour for period lookup (matches filter chip logic). */
export function toGtfsHour(h: number): number {
  return h < 6 ? h + 24 : h;
}

export function periodKeyForHour(h: number): PeriodKey | null {
  const gtfsH = toGtfsHour(h);
  return TIME_PERIODS.find(p => gtfsH >= p.startHour && gtfsH < p.endHour)?.key ?? null;
}

export function isHourInPeriod(h: number, periodKey: string): boolean {
  const gtfsH = toGtfsHour(h);
  const p = TIME_PERIODS.find(t => t.key === periodKey);
  return p != null && gtfsH >= p.startHour && gtfsH < p.endHour;
}

/** Sparkline data window: 6 AM–2 AM, then overnight tail 3 AM, 4 AM, 5 AM. */
export const SPARKLINE_START_HOUR = 5;
export const SPARKLINE_END_HOUR = 26;
/** GTFS hours for 3 AM and 4 AM — omitted when #100 moved 5 AM to the tail. */
export const SPARKLINE_OVERNIGHT_TAIL = [27, 28, SPARKLINE_START_HOUR] as const;
/** Display order: 6 AM → 2 AM, then 3 AM, 4 AM, 5 AM (#100 overnight tail). */
export const SPARKLINE_HOURS: readonly number[] = [
  ...Array.from(
    { length: SPARKLINE_END_HOUR - SPARKLINE_START_HOUR },
    (_, i) => i + SPARKLINE_START_HOUR + 1,
  ),
  ...SPARKLINE_OVERNIGHT_TAIL,
];

/** The four daytime periods, AM peak to evening: the bands Live reports and the periods a daytime check reads. */
export const DAYTIME_PERIOD_KEYS = ['amPeak', 'midday', 'pmPeak', 'evening'] as const satisfies readonly PeriodKey[];
export type DaytimePeriodKey = (typeof DAYTIME_PERIOD_KEYS)[number];
/**
 * CIV-5478 (DECISIONS 2026-12, Atlas-Internal c5ec589): the periods Live measures, all six, Late (11 PM-2 AM) and Overnight
 * (2-6 AM) included (CIV-5237 had added Late to the daytime four). The one list every Live surface reads: the analysis bands,
 * the Time pickers, links, speed and the MCP. A period shows only where the agency has enough trips in it (shared/livePeriods.ts).
 */
export const LIVE_PERIOD_KEYS: readonly PeriodKey[] = PERIOD_KEYS;
export type LivePeriodKey = PeriodKey;

/** The whole day plus Live's six periods, in report order: the one parts-of-the-day list every Live report reads. */
export const LIVE_BANDS: readonly ('all' | PeriodKey)[] = ['all', ...LIVE_PERIOD_KEYS];

/** Saturday or Sunday for a service date (YYYY-MM-DD), read at noon UTC so the day never shifts. */
export const isWeekendDate = (d: string): boolean => {
  const g = new Date(`${d}T12:00:00Z`).getUTCDay();
  return g === 0 || g === 6;
};

/** The grading windows (DEFAULT_CRITERIA), in minutes after midnight: 07:00–22:00 weekdays and Saturdays, 09:00–21:00 Sundays. */
export const WEEKDAY_GRADING_WINDOW = { start: 7 * 60, end: 22 * 60 } as const;
export const SATURDAY_GRADING_WINDOW = { start: 7 * 60, end: 22 * 60 } as const;
export const SUNDAY_GRADING_WINDOW = { start: 9 * 60, end: 21 * 60 } as const;

/**
 * The three windows the headline reads, in minutes from midnight: midday first, then PM peak,
 * then a sustained all-day (6-22h) value as the last resort.
 */
export const HEADLINE_WINDOWS = {
  midday: { ...PERIOD_MINUTES.midday },
  pmPeak: { ...PERIOD_MINUTES.pmPeak },
  allDay: { start: PERIOD_MINUTES.amPeak.start, end: 22 * 60 },
} as const;

/**
 * The night window: 2-5am, GTFS 26:00 to 29:00 (FREQUENCY_RULES rule 10). Night Service and the Overnight period read
 * it through the stretch fields (D7). The old 2-6am window was read by nothing but the cross-midnight fold, which only
 * checks that a window ends after midnight, so it is gone (CIV-1812 item 1).
 */
export const STRETCH_NIGHT_START_MIN = 26 * 60;
export const STRETCH_NIGHT_END_MIN = 29 * 60;
/**
 * The night window's midpoint, 3:30 (D8): service runs at night when it has departures on both sides of it, 3:30 counting
 * as the later side. CIV-1764: a direction with no departure from 2:00 up to 3:30 doesn't run at night, so its departures
 * later in the Overnight period are the day's own start-up trips, not night service (TTC 25 Steeles at 5:36-6:00).
 */
export const NIGHT_MIDPOINT_MIN = (STRETCH_NIGHT_START_MIN + STRETCH_NIGHT_END_MIN) / 2;

/** Sustained frequent service reads 7am-7pm; the research flags read 7am-7pm (daytime) and 7am-midnight (extended). */
export const FREQUENT_SERVICE_WINDOW_START_MIN = 7 * 60;
export const FREQUENT_SERVICE_WINDOW_END_MIN = 19 * 60;
export const RESEARCH_FREQUENT_SERVICE_START_MIN = 7 * 60;
export const RESEARCH_FREQUENT_SERVICE_DAYTIME_END_MIN = 19 * 60;
export const RESEARCH_FREQUENT_SERVICE_EXTENDED_END_MIN = MINUTES_PER_DAY;
