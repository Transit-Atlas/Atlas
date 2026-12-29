import { describe, expect, it } from 'vitest';
import { billingMonth, budgetLine, budgetMarks, budgetPace, limitsFor, monthBill, type DayCount } from '../ops/cloudflareBudget';
import { issueMarks, markedSpikes, opClass, r2OpsIssueBody } from '../ops/r2-ops-check';

/** The account's real daily totals, from the daily check's own logs: [day, Class A, Class B]. */
const REAL: Array<[string, number, number]> = [
  ['2026-11-13', 17_985, 141_308], ['2026-11-14', 33_571, 255_465], ['2026-11-15', 41_542, 601_311], ['2026-11-16', 56_064, 312_298], ['2026-11-17', 25_171, 131_924],
  ['2026-11-18', 19_322, 228_320], ['2026-11-19', 33_015, 488_522], ['2026-11-20', 27_302, 336_286], ['2026-11-21', 105_178, 421_118],
  ['2026-12-18', 142_799, 331_062], ['2026-12-19', 143_430, 252_705], ['2026-12-20', 103_173, 578_981], ['2026-12-21', 241_951, 876_178],
  ['2026-12-22', 249_999, 987_491], ['2026-12-23', 101_810, 1_203_208], ['2026-12-24', 264_583, 1_340_528], ['2026-12-25', 109_153, 1_645_311], ['2026-12-26', 56_538, 566_457],
];
const rows: DayCount[] = REAL.flatMap(([date, a, b]) => [
  { date, bucket: 'atlas', action: 'PutObject', requests: a }, { date, bucket: 'atlas-live', action: 'GetObject', requests: b }, { date, bucket: 'atlas', action: 'DeleteObject', requests: 5_000_000 },
]);
const pace = (day: string) => budgetPace(rows, day, opClass);

describe('the Cloudflare bill against its budget (CIV-7596)', () => {
  it('follows the billing month, which starts on the 18th', () => {
    expect(billingMonth('2026-12-17')).toEqual({ from: '2026-11-18', days: 30 });
    expect(billingMonth('2026-12-18')).toEqual({ from: '2026-12-18', days: 31 });
    expect(billingMonth('2027-01-02')).toEqual({ from: '2026-12-18', days: 31 });
    expect(billingMonth('2027-02-20')).toEqual({ from: '2027-02-18', days: 28 });
  });

  it("prices a month as Cloudflare does: whole millions past the free ones, rounded up (last month's bill, $36.12)", () => {
    expect(monthBill({ A: 5_380_000, B: 28_900_000 })).toBeCloseTo(36.12, 2);
    expect(monthBill({ A: 1_000_000, B: 10_000_000 })).toBeCloseTo(6.78, 2);
    expect(monthBill({ A: 1_000_001, B: 0 })).toBeCloseTo(11.28, 2);
  });

  it('has a looser limit for the month under way, then the free operations from January 18', () => {
    expect(limitsFor('2026-12-18')).toMatchObject({ A: 2_000_000, B: 16_000_000 });
    expect(limitsFor('2027-01-18')).toMatchObject({ A: 1_000_000, B: 10_000_000 });
    expect(limitsFor('2027-06-18')).toMatchObject({ A: 1_000_000, B: 10_000_000 });
    expect(monthBill(limitsFor('2027-01-18'))).toBeLessThan(10);
  });

  it('against the free operations, would have spoken up on the third day of the $40.82 month, and not before', () => {
    expect(pace('2026-11-19').over).toBe(false);
    expect(pace('2026-11-20')).toMatchObject({ from: '2026-11-18', day: 3, days: 30, overIn: ['B'], over: true });
    expect(pace('2026-11-21').overIn).toEqual(['A', 'B']);
  });

  it('counts exactly at the limit as within it', () => {
    const month = (a: number) => budgetPace([{ date: '2027-02-17', bucket: 'atlas', action: 'PutObject', requests: a }], '2027-02-17', opClass);
    expect(month(1_000_000).over).toBe(false);
    expect(month(1_000_001).overIn).toEqual(['A']);
  });

  it('is over both limits this month, where the spike check said "0 above normal"', () => {
    const p = pace('2026-12-25');
    expect(p).toMatchObject({ day: 8, days: 31, soFar: { A: 1_356_898, B: 7_215_464 }, overIn: ['A', 'B'], over: true });
    expect(p.bill).toBeCloseTo(40.08, 2);
    expect(budgetLine(p)).toContain('day 8 of 31: $11.28 so far, and $40.08 before tax if the days left run like the last 3 (2026-12-23 to 2026-12-25; one busy day among them keeps this high until it drops out). Writes and lists (Class A) 1,356,898 so far');
    expect(budgetLine(p)).toContain("OVER the month's limit of 2,000,000");
    expect(p.causes.map(c => [c.bucket, c.cls])).toEqual([['atlas', 'A'], ['atlas-live', 'B']]);
  });

  it("drops the days before a saving once three have passed, where a week's average still says $26", () => {
    // The rate read on December 27: about 17,000 writes and 343,000 reads a day.
    const since: DayCount[] = ['2026-12-27', '2026-12-28', '2026-12-29'].flatMap(date => [
      { date, bucket: 'atlas', action: 'PutObject', requests: 17_000 }, { date, bucket: 'atlas-live', action: 'GetObject', requests: 343_000 },
    ]);
    expect(pace('2026-12-26').over).toBe(true);
    const p = budgetPace([...rows, ...since], '2026-12-29', opClass);
    expect(p).toMatchObject({ pace: { A: 1_787_436, B: 15_327_921 }, over: false });
    expect(p.bill).toBeCloseTo(13.44, 2);
  });

  it('a quiet month is within it, and the issue stays shut', () => {
    const quiet = budgetPace([{ date: '2026-12-20', bucket: 'atlas', action: 'PutObject', requests: 20_000 }], '2026-12-20', opClass);
    expect(quiet.over).toBe(false);
    expect(quiet.bill).toBeLessThan(10);
    expect(issueMarks('2026-12-20', [], quiet)).toEqual([]);
  });

  it('opens the one issue with no spike, naming the two causes and their jobs, and does not update it every day', () => {
    const p = pace('2026-12-25'), at = { hours: ['05'], jobs: [{ name: 'Feeds: download new feeds', runs: 2, url: 'u' }] };
    const body = r2OpsIssueBody('2026-12-25', [], undefined, { pace: p, causes: p.causes.map(c => ({ ...c, ...at })) });
    expect(body).toContain('**atlas, Class A: 1,356,898** so far.');
    expect(body).toContain('[Feeds: download new feeds](u) (2 runs)');
    expect(body).not.toContain('ran well past the 14 days before');
    expect(markedSpikes(body)).toEqual(issueMarks('2026-12-25', [], p));
    expect(budgetMarks(p)).toEqual(['budget 2026-12-18 A+B over $40.00']);
    expect(budgetMarks({ ...p, bill: 48 })).toEqual(budgetMarks(p));
    expect(budgetMarks({ ...p, bill: 51 })).not.toEqual(budgetMarks(p));
  });
});
