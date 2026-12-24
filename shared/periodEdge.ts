/**
 * CIV-3186: a period's edge, the one type every card, list, agency page, Studio comparison and pipeline file carries. A late
 * start (`from`) or early end (`until`), in minutes after midnight, and the spacing where the period runs (`every`).
 */
export interface PeriodEdge {
  from?: number;
  until?: number;
  every: number;
  /** CIV-1913: the longest wait after `until` when the period slows down rather than ends ("every 15 until 8:57 PM, then every 30"). */
  then?: number;
  /** #1724: the one long wait after `until` that `then` leaves out ("then every 25 min, with one 37 min gap"). */
  thenGap?: number;
  /**
   * CIV-3135 (Ryan, 2026-11-28, "1"): a slow start's longest wait before `from` (the period's value), so the card reads
   * "every 32 min, then every 17 from 4:37 PM" and a plain "from" only ever means the first bus.
   */
  before?: number;
  /**
   * CIV-6272: a slow start's buses before `from`, in minutes after midnight, written only where there are two or more and the
   * longest of their waits (`before`) would point at a bus that doesn't run (RFTA BRT: 9:05, 1:20, then every 15 from 1:50 PM
   * read "At 9:35 AM").
   */
  early?: readonly number[];
  /**
   * CIV-6221: the clock times this edge's words name (from, until, an early bus) that Atlas worked out between a trip's timed stops
   * (the feed times only some stops), in minutes after midnight, written only where there is one. A card marks exactly these
   * times "about"; an edge without the field reads as none estimated.
   */
  est?: readonly number[];
}

/**
 * CIV-5343: whether an edge holds a late start or an early end (a `from` or an `until`), the one test every card, list and
 * pipeline file asks; an edge with only `every` (or none) doesn't. Null-safe; narrows the edge to a non-null one with a time, and leaves the false branch its own type.
 */
export function edgeHasTimes<E extends { from?: number | null; until?: number | null }>(e: E | null | undefined): e is E & ({ from: number } | { until: number }) {
  return e != null && (e.from != null || e.until != null);
}

/**
 * The one field-by-field copy of an edge: each field it has, none it lacks (no `key: undefined` in written files), and nothing
 * else it carries (a stretch index, partOfRoute). A new edge field is added here and in PeriodEdge, nowhere else.
 */
export function copyPeriodEdge(e: PeriodEdge): PeriodEdge {
  return {
    ...(e.from != null ? { from: e.from } : {}),
    ...(e.until != null ? { until: e.until } : {}),
    every: e.every,
    ...(e.then != null ? { then: e.then } : {}),
    ...(e.thenGap != null ? { thenGap: e.thenGap } : {}),
    ...(e.before != null ? { before: e.before } : {}),
    ...(e.early != null ? { early: e.early } : {}),
    ...(e.est != null ? { est: e.est } : {}),
  };
}

/**
 * CIV-6221: every clock time an edge's words can name, in minutes: its late start, its early end, the earlier buses of a slow
 * start (the one `before` minutes ahead of `from`, or those listed in `early`). The one list the pipeline checks against the
 * times Atlas worked out, so `est` can only ever hold a time the words name.
 */
export function edgeClockMinutes(e: Pick<PeriodEdge, 'from' | 'until' | 'before' | 'early'>): number[] {
  const out: number[] = [];
  if (e.from != null) out.push(e.from);
  if (e.until != null) out.push(e.until);
  if (e.from != null && e.before != null) out.push(e.from - e.before);
  for (const t of e.early ?? []) out.push(t);
  return out;
}
