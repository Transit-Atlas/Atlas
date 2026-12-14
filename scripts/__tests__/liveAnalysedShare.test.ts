import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { analysedShareProblem } from '../live/live-agency-summary';
import { LIVE_MIN_ANALYSED_SHARE } from '../../shared/rules/live';

// 2026-12-13: every TTC route crashed (a missing import) and the refresh still built an empty report that a scheduled run
// would have published over the good one. The refresh now fails instead.
describe('Live refresh stops when the analysis broke', () => {
  const s = (ranked: number, held: number, total = 225) => ({ totalRoutes: total, routes: Array(ranked).fill(0), held: Array(held).fill(0) });
  it('fails with no route analysed, or under the share', () => {
    expect(analysedShareProblem(s(0, 0))).toMatch(/only 0 of 225 routes/);
    expect(analysedShareProblem(s(Math.ceil(LIVE_MIN_ANALYSED_SHARE * 225) - 2, 1))).not.toBeNull();
    expect(analysedShareProblem(s(0, 0, 0))).not.toBeNull();
  });
  it("reads the share of the routes the run set out to analyse: Studio's 33 followed TTC routes of 225 (CIV-5681)", () => {
    expect(analysedShareProblem(s(32, 1))).toMatch(/only 33 of 225 routes/);
    expect(analysedShareProblem(s(32, 1), 33)).toBeNull();
    expect(analysedShareProblem(s(5, 0), 33)).toMatch(/only 5 of 33 routes/);
    expect(analysedShareProblem(s(196, 24), 225)).toBeNull();
  });
  it('passes a normal run (196 ranked, 24 held of 225)', () => {
    expect(analysedShareProblem(s(196, 24))).toBeNull();
  });
  it('a route that crashes after printing its first lines still fails (pipefail), and the TTC summary checks the share', () => {
    const sh = readFileSync('scripts/live/live-analyze.sh', 'utf8');
    expect(sh).toMatch(/\( set -o pipefail\s+LIVE_SKIP_AGENCY_SUMMARY=/);
    expect(sh).toContain('live-agency-summary.ts ttc --check-share --attempted "${#ROUTES[@]}" || exit 1');
  });
});
