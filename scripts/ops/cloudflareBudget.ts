/**
 * CIV-7596: Cloudflare's bill for the month at the current pace, against a budget. The daily R2 check (r2-ops-check.ts) only
 * compared a day with the 14 before it, so a month that was costly throughout looked normal ($40.82, Nov 18 to Dec 17 2026).
 */

/** Dollars a month before tax (Ryan, 2026-12-18, CIV-6370). The one place it is set. */
export const CLOUDFLARE_BUDGET = 10;
/** The invoice runs from this day of the month (invoice IN-95287951: Nov 18 to Dec 17). */
export const BILLING_DAY = 18;
/** What the bill holds besides R2 operations, from that invoice: Workers Paid $5.00, CPU $0.64, storage $1.14. */
export const FIXED_COSTS = 6.78;
/** R2's price per million and its free operations a month; Cloudflare bills whole millions, rounded up. */
export const R2_PRICE = { A: { perMillion: 4.5, free: 1_000_000 }, B: { perMillion: 0.36, free: 10_000_000 } } as const;
/** The days whose average is taken for the rest of the month. */
export const PACE_DAYS = 7;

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
  soFar: { A: number; B: number }; pace: { A: number; B: number };
  billSoFar: number; bill: number; over: boolean;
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
  return { from, day: done, days, soFar, pace, billSoFar: monthBill(soFar), bill, over: bill > CLOUDFLARE_BUDGET, causes };
}

const n = (x: number) => x.toLocaleString('en-US');
const usd = (x: number) => `$${x.toFixed(2)}`;

/** The one line the log prints every day. */
export const budgetLine = (p: BudgetPace) =>
  `Cloudflare bill, month from ${p.from}, day ${p.day} of ${p.days}: ${usd(p.billSoFar)} so far, on pace for ${usd(p.bill)} before tax, ${p.over ? 'OVER' : 'within'} the ${usd(CLOUDFLARE_BUDGET)} budget. Class A ${n(p.soFar.A)} so far, ${n(p.pace.A)} by month end; Class B ${n(p.soFar.B)}, ${n(p.pace.B)}.`;

/** What the issue's marker says of the budget: it changes with the month and each further $10, not every day. */
export const budgetMarks = (p: BudgetPace): string[] => (p.over ? [`budget ${p.from} over ${usd(Math.floor(p.bill / 10) * 10)}`] : []);
