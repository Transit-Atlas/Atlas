/**
 * CIV-5448 (Ryan, 2026-12-14, DECISIONS "History hides Winnipeg 18's Sep 2012 PM peak figure"): a History figure known to
 * be wrong that can't be re-read (its source zip is gone) is left out, one value at a time, by the agency's
 * `historyHiddenFigures` in config/agencies/{slug}.json. Each entry names one route, one period file (its period key), one
 * day (rep = weekday, sat, sun) and one part of the day; the build drops that value (and its shared-stretch partner, so no
 * "every 10–" range is left behind), and the History page, its chart and the MCP all read the gap as no figure.
 * Everything else on the route is untouched. Deleting the entry undoes it at the next History build.
 */
import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { PERIOD_KEYS, type PeriodKey } from '../shared/rules/periods.js';
import type { HeadwayByPeriod } from '../shared/config.js';
import type { HistoryDayValue, HistorySnapshotV2 } from '../shared/historyV2.js';

export type HiddenFigureDay = 'rep' | 'sat' | 'sun';
export interface HistoryHiddenFigure {
  route: string;
  /** The period file's key (history-v2/{slug}/{period}.json), e.g. 20120902. */
  period: string;
  day: HiddenFigureDay;
  part: PeriodKey;
  reason: string;
  issue: string;
  date: string;
}

const DAYS: readonly HiddenFigureDay[] = ['rep', 'sat', 'sun'];
const str = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/** An agency's entries, checked; a malformed entry throws, so a typo fails the config test before it ships. */
export function parseHistoryHiddenFigures(slug: string, raw: unknown): HistoryHiddenFigure[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(`${slug}: historyHiddenFigures must be a list`);
  return raw.map((e, i) => {
    const o = (e ?? {}) as Record<string, unknown>;
    const where = `${slug}: historyHiddenFigures[${i}]`;
    if (!str(o.route)) throw new Error(`${where}: route is required`);
    if (typeof o.period !== 'string' || !/^\d{8}$/.test(o.period)) throw new Error(`${where}: period must be a period key (YYYYMMDD)`);
    if (!DAYS.includes(o.day as HiddenFigureDay)) throw new Error(`${where}: day must be one of ${DAYS.join(', ')}`);
    if (!PERIOD_KEYS.includes(o.part as PeriodKey)) throw new Error(`${where}: part must be one of ${PERIOD_KEYS.join(', ')}`);
    for (const f of ['reason', 'issue', 'date'] as const) if (!str(o[f])) throw new Error(`${where}: ${f} is required`);
    return { route: o.route as string, period: o.period as string, day: o.day as HiddenFigureDay, part: o.part as PeriodKey, reason: o.reason as string, issue: o.issue as string, date: o.date as string };
  });
}

/** Every agency's entries from config/agencies (agencies with none are left out). */
export function readHistoryHiddenFigures(dir = resolve('config/agencies')): Record<string, HistoryHiddenFigure[]> {
  const out: Record<string, HistoryHiddenFigure[]> = {};
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'order.json').sort()) {
    const config = JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as { slug?: string; historyHiddenFigures?: unknown };
    const slug = config.slug ?? f.replace(/\.json$/, '');
    const entries = parseHistoryHiddenFigures(slug, config.historyHiddenFigures);
    if (entries.length) out[slug] = entries;
  }
  return out;
}

type HideableSnapshot = {
  periodKey: string;
  headwayByPeriod?: HeadwayByPeriod;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
  v2?: HistorySnapshotV2;
};

const without = (p: HeadwayByPeriod | undefined, part: PeriodKey): HeadwayByPeriod | undefined => {
  if (!p || !(part in p)) return p;
  const { [part]: _hidden, ...rest } = p;
  return rest;
};
const hasValue = (p: HeadwayByPeriod | undefined, part: PeriodKey) => typeof p?.[part] === 'number';

function hideOne<S extends HideableSnapshot>(s: S, e: HistoryHiddenFigure): { snap: S; hid: boolean } {
  if (e.day === 'rep') {
    const hid = hasValue(s.v2?.rep.p, e.part) || hasValue(s.headwayByPeriod, e.part);
    if (!hid) return { snap: s, hid };
    const snap: S = { ...s, headwayByPeriod: without(s.headwayByPeriod, e.part), trunkHeadwayByPeriod: without(s.trunkHeadwayByPeriod, e.part) };
    if (!snap.headwayByPeriod) delete snap.headwayByPeriod;
    if (!snap.trunkHeadwayByPeriod) delete snap.trunkHeadwayByPeriod;
    if (s.v2) {
      const rep = { ...s.v2.rep, p: without(s.v2.rep.p, e.part), tp: without(s.v2.rep.tp, e.part) };
      if (!rep.p) delete rep.p;
      if (!rep.tp) delete rep.tp;
      snap.v2 = { ...s.v2, rep };
    }
    return { snap, hid };
  }
  const dayValue: HistoryDayValue | undefined = s.v2?.[e.day];
  if (!s.v2 || !dayValue || 'none' in dayValue || !hasValue(dayValue.p, e.part)) return { snap: s, hid: false };
  const next = { ...dayValue, p: without(dayValue.p, e.part) } as HistoryDayValue & { p?: HeadwayByPeriod; tp?: HeadwayByPeriod };
  if ('tp' in next) next.tp = without(next.tp, e.part);
  return { snap: { ...s, v2: { ...s.v2, [e.day]: next } }, hid: true };
}

/**
 * One route's built snapshots with its entries' values left out. Snapshots are copied, never changed in place. Returns the
 * entries that matched no value (wrong route or period, or the value is already absent) so the build can warn about them.
 */
export function hideHistoryFigures<S extends HideableSnapshot>(route: string, snapshots: S[], entries: readonly HistoryHiddenFigure[] | undefined): { snapshots: S[]; matched: HistoryHiddenFigure[] } {
  const mine = (entries ?? []).filter(e => e.route === route);
  if (!mine.length) return { snapshots, matched: [] };
  const matched = new Set<HistoryHiddenFigure>();
  const out = snapshots.map(s => {
    let cur = s;
    for (const e of mine) {
      if (e.period !== s.periodKey) continue;
      const r = hideOne(cur, e);
      cur = r.snap;
      if (r.hid) matched.add(e);
    }
    return cur;
  });
  return { snapshots: out, matched: [...matched] };
}

/** An entry that hid nothing, in words for the build log. */
export const hiddenFigureMiss = (slug: string, e: HistoryHiddenFigure) =>
  `${slug} route ${e.route} period ${e.period} ${e.day} ${e.part} (${e.issue}): historyHiddenFigures matched no figure; check the route key and period, or delete the entry`;
