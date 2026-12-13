/**
 * CIV-5077: shrink-only baselines are one-way. A count above its baseline (or a new key) fails; a count below it
 * passes, and the merge lowers the baseline (scripts/ops/shrink-baselines.sh, run by merge-batch-lib.sh), so a branch
 * that removes a finding never edits the baseline and parallel branches stop conflicting over its counts.
 * Pure, so the unit test can feed it counts.
 */

/** Keys whose count is above the baseline (a missing key counts as 0), as "key: now (baseline was)". */
export function countsOver(now, listed) {
  return Object.entries(now).filter(([k, n]) => n > (listed[k] ?? 0)).map(([k, n]) => `${k}: ${n} (baseline ${listed[k] ?? 0})`);
}

/** Keys whose count fell below the baseline or is gone, as "key: now (baseline was)": the merge will lower them. */
export function countsUnder(now, listed) {
  return Object.entries(listed).filter(([k, n]) => (now[k] ?? 0) < n).map(([k, n]) => `${k}: ${now[k] ?? 0} (baseline ${n})`);
}

/** The baseline lowered to today's counts: gone keys dropped; never a raised count or a new key. */
export function countsLowered(listed, now) {
  return Object.fromEntries(Object.entries(listed).filter(([k]) => now[k]).map(([k, n]) => [k, Math.min(n, now[k])]));
}
