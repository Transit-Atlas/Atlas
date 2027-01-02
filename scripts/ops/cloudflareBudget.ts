/**
 * CIV-7596: Cloudflare's bill for the month at the current pace, against fixed limits. The daily R2 check (r2-ops-check.ts) only
 * compared a day with the 14 before it, so a month that was costly throughout looked normal ($40.82, Nov 18 to Dec 17 2026).
 */

/** The operations a month may reach, from the billing month starting `from` (the plan on CIV-6370, 2026-12-26). The one place they are set. */
export const MONTH_LIMITS = [
  // 2 million writes, not 3 (CIV-7818): each started million costs $4.50, and since the savings the month can end under the second.
  { from: '2026-12-18', A: 2_000_000, B: 16_000_000 },
  // The free operations: past either, the month costs more than the plan, storage and CPU.
  { from: '2027-01-18', A: 1_000_000, B: 10_000_000 },
] as const;
export const limitsFor = (monthFrom: string): { A: number; B: number } => MONTH_LIMITS.findLast(l => l.from <= monthFrom) ?? MONTH_LIMITS.at(-1)!;
/** The invoice runs from this day of the month (invoice IN-95287951: Nov 18 to Dec 17). */
export const BILLING_DAY = 18;
/** What the bill holds besides R2 operations, from that invoice: Workers Paid $5.00, CPU $0.64, storage $1.14. */
export const FIXED_COSTS = 6.78;
/** R2's price per million and its free operations a month; Cloudflare bills whole millions, rounded up. */
export const R2_PRICE = { A: { perMillion: 4.5, free: 1_000_000 }, B: { perMillion: 0.36, free: 10_000_000 } } as const;
/**
 * The days whose average is taken for the rest of the month. Three, not seven: a week's average keeps days from before a saving
 * for a week after it, and on December 27, 2026 the line said $32.34 where the new rate pointed to about $20 (CIV-6370).
 */
export const PACE_DAYS = 3;

export type OpClass = 'A' | 'B' | 'free';
export interface DayCount { date: string; bucket: string; action: string; requests: number }

const DAY = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The first day of the billing month holding `day`, and how many days that month has. */
export function billingMonth(day: string): { from: string; days: number } {
  const d = new Date(ms(day)), back = d.getUTCDate() < BILLING_DAY ? -1 : 0;
  const start = (add: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + add, BILLING_DAY);
  return { from: iso(start(back)), days: (start(back + 1) - start(back)) / DAY };
}

/** The month's bill before tax for these many operations. */
export function monthBill(ops: { A: number; B: number }): number {
  const cost = (cls: 'A' | 'B') => Math.ceil(Math.max(0, ops[cls] - R2_PRICE[cls].free) / 1e6) * R2_PRICE[cls].perMillion;
  return FIXED_COSTS + cost('A') + cost('B');
}

export interface BudgetPace {
  from: string; day: number; days: number;
  /** The days the pace is taken from, first and last. */
  paceFrom: string; paceTo: string;
  soFar: { A: number; B: number }; pace: { A: number; B: number };
  billSoFar: number; bill: number;
  limits: { A: number; B: number };
  /** The classes whose pace passes the month's limit. */
  overIn: Array<'A' | 'B'>; over: boolean;
  /** The two bucket-and-class pairs that cost most this month, before the free operations. */
  causes: Array<{ bucket: string; cls: 'A' | 'B'; count: number }>;
}

/** The month up to and including `day`, and where it ends if the days left run at the average of the last PACE_DAYS. */
export function budgetPace(rows: readonly DayCount[], day: string, classOf: (action: string) => OpClass): BudgetPace {
  const { from, days } = billingMonth(day), recent = iso(ms(day) - (PACE_DAYS - 1) * DAY);
  const soFar = { A: 0, B: 0 }, last = { A: 0, B: 0 };
  const by = new Map<string, BudgetPace['causes'][number]>();
  for (const r of rows) {
    const cls = classOf(r.action);
    if (cls === 'free' || r.date > day) continue;
    if (r.date >= recent) last[cls] += r.requests;
    if (r.date < from) continue;
    soFar[cls] += r.requests;
    const key = `${r.bucket} ${cls}`, cause = by.get(key) ?? { bucket: r.bucket, cls, count: 0 };
    cause.count += r.requests;
    by.set(key, cause);
  }
  const done = (ms(day) - ms(from)) / DAY + 1;
  const end = (cls: 'A' | 'B') => Math.round(soFar[cls] + (last[cls] / PACE_DAYS) * (days - done));
  const pace = { A: end('A'), B: end('B') }, bill = monthBill(pace);
  const price = (c: { cls: 'A' | 'B'; count: number }) => c.count * R2_PRICE[c.cls].perMillion;
  const causes = [...by.values()].sort((a, b) => price(b) - price(a)).slice(0, 2);
  const limits = limitsFor(from), overIn = (['A', 'B'] as const).filter(cls => pace[cls] > limits[cls]);
  return { from, day: done, days, paceFrom: recent, paceTo: day, soFar, pace, billSoFar: monthBill(soFar), bill, limits, overIn, over: overIn.length > 0, causes };
}

const n = (x: number) => x.toLocaleString('en-US');
const usd = (x: number) => `$${x.toFixed(2)}`;

const opsText = (p: BudgetPace, cls: 'A' | 'B') =>
  `${cls === 'A' ? 'Writes and lists (Class A)' : 'Reads (Class B)'} ${n(p.soFar[cls])} so far, on pace for ${n(p.pace[cls])}, ${p.overIn.includes(cls) ? 'OVER' : 'within'} the month's limit of ${n(p.limits[cls])}`;

/** The one line the log prints every day. */
export const budgetLine = (p: BudgetPace) =>
  `Cloudflare bill, month from ${p.from}, day ${p.day} of ${p.days}: ${usd(p.billSoFar)} so far, and ${usd(p.bill)} before tax if the days left run like the last ${PACE_DAYS} (${p.paceFrom} to ${p.paceTo}; one busy day among them keeps this high until it drops out). ${opsText(p, 'A')}; ${opsText(p, 'B')}.`;

/** What the issue's marker says of the budget: it changes with the month, the class over its limit and each further $10, not every day. */
export const budgetMarks = (p: BudgetPace): string[] => (p.over ? [`budget ${p.from} ${p.overIn.join('+')} over ${usd(Math.floor(p.bill / 10) * 10)}`] : []);
