import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIVE_MIN_HEALTHY_DAYS_PER_WEEK } from '../../shared/rules/live';
import type { LiveV3 } from '../../shared/liveDashboard';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';
import { STUDIO_LIVE_KEEP_RUNS, acceptStudioLiveBuild, goodDaysByWeek, nextStudioLivePointer, runsToPrune, studioLiveRunPrefix } from '../studioLiveRun';

// CIV-2077: Studio's Live files rebuild daily in the cloud, with the two checks from docs/operations/LIVE_ANALYSIS.md.
const v3 = (thisWeek: string[], lastWeek: string[]) => ({ weekly: { thisWeek: { healthyDates: thisWeek }, lastWeek: { healthyDates: lastWeek } } }) as unknown as LiveV3;
const days = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `2026-11-${String(from + i).padStart(2, '0')}`);
const N = LIVE_MIN_HEALTHY_DAYS_PER_WEEK;

describe('thin weeks', () => {
  it('counts a good day once across routes', () => {
    expect(goodDaysByWeek([v3(days(2), days(1)), v3(days(3), []), undefined])).toEqual({ thisWeek: 3, lastWeek: 1 });
  });

  it('replaces an agency only when each week has the shared minimum of good days', () => {
    const full = { lastWeekGoodDays: N };
    expect(acceptStudioLiveBuild({ thisWeek: N, lastWeek: N }, full)).toBe(true);
    expect(acceptStudioLiveBuild({ thisWeek: N - 1, lastWeek: N }, full)).toBe(false);
    expect(acceptStudioLiveBuild({ thisWeek: N, lastWeek: N - 1 }, full)).toBe(false);
  });

  it('a first build needs only this week', () => {
    expect(acceptStudioLiveBuild({ thisWeek: N, lastWeek: 0 }, null)).toBe(true);
    expect(acceptStudioLiveBuild({ thisWeek: N - 1, lastWeek: 0 }, undefined)).toBe(false);
  });

  it('so does a build after one that had only this week (CIV-4066, #2177: young agencies froze for a week)', () => {
    // An agency 9 days into recording: "last week" holds 2 dates, and its previous build had last week 0.
    const firstWeekOnly = { lastWeekGoodDays: 0 };
    expect(acceptStudioLiveBuild({ thisWeek: 7, lastWeek: 2 }, firstWeekOnly)).toBe(true);
    expect(acceptStudioLiveBuild({ thisWeek: N - 1, lastWeek: 2 }, firstWeekOnly)).toBe(false);
    expect(acceptStudioLiveBuild({ thisWeek: N, lastWeek: N - 1 }, { lastWeekGoodDays: N - 1 })).toBe(true);
  });
});

describe('pointer and runs', () => {
  const files = { files: ['kingston-1-segments.json'], thisWeekGoodDays: 5, lastWeekGoodDays: 5 };

  it('points rebuilt agencies at the new run and keeps the rest on theirs', () => {
    const prev = nextStudioLivePointer(null, '100', 't1', { kingston: files, hamilton: files });
    const next = nextStudioLivePointer(prev, '101', 't2', { kingston: files });
    expect(next.agencies.kingston.run).toBe('101');
    expect(next.agencies.hamilton.run).toBe('100');
    expect(next.agencies.hamilton.builtAt).toBe('t1');
  });

  it('prunes only runs nothing points at, keeping the newest few', () => {
    const runs = ['90', '91', '92', '93', '94', '100', '101'];
    const keys = runs.map(r => `${studioLiveRunPrefix(r)}kingston/a.json`);
    const pointer = nextStudioLivePointer(nextStudioLivePointer(null, '90', 't', { hamilton: files }), '101', 't', { kingston: files });
    const pruned = runsToPrune(keys, pointer).map(k => k.split('/')[2]);
    const unused = runs.filter(r => r !== '90' && r !== '101');
    expect(pruned).toEqual(unused.slice(0, unused.length - STUDIO_LIVE_KEEP_RUNS));
    expect(pruned).not.toContain('90');
  });
});

describe('the cloud script (public repository)', () => {
  const src = readFileSync(resolve(__dirname, '../studio/studio-live-cloud.ts'), 'utf8');

  // #1811: every printing call, and every helper that wraps one (such as CIV-2910's reasons.push), may interpolate
  // only these counts; anything else (a slug, route, reason or error message) must go to the private log.
  const COUNTS = new Set(['++agenciesDone', 'daysOut.length',
    // CIV-3866: the daily watch's totals (names only in the private log).
    'staleCount', 'neverBuiltCount', 'thinCount', 'collapsedCount', 'healthWritten', 'minutes()', 'fileCount', 'thin', 'failed', 'stale.length',
    'Object.keys(built).length', 'Object.keys(pointer.agencies).length',
    // #1789 (CIV-2907): the partway-start totals; the per-agency lines go to the private log.
    'partwayTotal.runs', 'partwayTotal.starts', 'partway.size',
    // CIV-7705: how many joined files went up or would, and how many read back differently.
    'packs', 'wrong', 'objects',
    // CIV-3866: how many kept agencies each side of the good-days rule held back (totals, not per agency).
    'keptNoRoutes', 'keptThisWeek', 'keptLastWeek',
    // CIV-7607: the daily watch's days taken from saved minutes or listed, and a dry run's comparison of the two (totals over the feeds).
    'daysSaved', 'daysListed', 'savedChecked', 'feedsRelisted', 'savedWrong', 'feedsCorrected',
    // CIV-5256: how many kept their files because recording started under a day ago (a total).
    'keptNotRecordedYet',
    // CIV-4072: how many route Speed files were built and how many stretches in them have a figure (totals, not per agency).
    'speedCounts.routes', 'speedCounts.measured']);
  const callArgs = (from: number) => {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) return src.slice(from, i + 1);
    }
    return src.slice(from);
  };
  const printers = /console\.\w+\(|process\.(stdout|stderr)\.write\(/g;
  // A helper prints if its declaration (`const x = …;` or `function x(…) {…}`, brackets balanced) calls a printer.
  const declaration = (from: number) => {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
      const c = src[i];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c) && --depth === 0 && c === '}' && src.slice(from, from + 8) === 'function') return src.slice(from, i + 1);
      else if (c === ';' && depth === 0) return src.slice(from, i);
    }
    return src.slice(from);
  };
  const declared = [...src.matchAll(/^\s*(?:export\s+)?(?:const|let|async function|function)\s+(\w+)/gm)]
    .map(m => ({ name: m[1], body: declaration(m.index! + m[0].indexOf(m[0].trim())) }));
  // Transitively: a helper that calls a printing helper prints too.
  const helpers: string[] = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const d of declared) {
      if (helpers.includes(d.name)) continue;
      if (/console\.\w+\(|process\.std(?:out|err)\.write\(/.test(d.body) || helpers.some(h => new RegExp(`\\b${h}\\b`).test(d.body))) { helpers.push(d.name); grew = true; }
    }
  }
  const calls = [
    ...[...src.matchAll(printers)].map(m => callArgs(m.index! + m[0].length - 1)),
    ...helpers.flatMap(h => [...src.matchAll(new RegExp(`\\b${h}(?:\\.\\w+)?\\(`, 'g'))].map(m => callArgs(m.index! + m[0].length - 1))),
  ];

  it('prints counts only: no agency, route, reason or figure in its log lines (#1811)', () => {
    // The reasons name agencies, so they go only to the private log.
    expect(src).toMatch(/const reasons = \{ push: \(r: string\) => appendFileSync\(log,/);
    expect(helpers).not.toContain('reasons');
    expect(calls.length).toBeGreaterThan(5);
    for (const call of calls) {
      // A helper's own definition is checked through the printing calls inside it.
      if (/=>|\{\n/.test(call)) continue;
      for (const [, expr] of call.matchAll(/\$\{([^}]*)\}/g)) expect(COUNTS.has(expr.trim()) || /^Math\.round\(/.test(expr.trim()), `${expr} in ${call}`).toBe(true);
      // A plain variable passed to a printer could be anything.
      expect(call, call).not.toMatch(/^\(\s*[a-zA-Z_][\w.]*\s*[,)]/);
    }
    expect(src).not.toMatch(/stdio:\s*'inherit'/);
  });

  // CIV-5463: the health rows go to the private bucket. CIV-6490: the issue (private Atlas-Internal) names the agencies through
  // watchNameLines only; the body is never printed, so the public log stays counts only (#1811).
  it('the watch report body interpolates only counts, the day, the run URL, the private key and the name lines; health files go to the private bucket only', () => {
    const watch = readFileSync(resolve(__dirname, '../studioLiveWatch.ts'), 'utf8');
    const fn = watch.slice(watch.indexOf('export function watchReport'));
    const exprs = [...fn.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1].trim());
    expect(exprs.length).toBeGreaterThan(4);
    for (const e of exprs) expect(/^(r\.(stale|recording|thin|recorders|day|runUrl|namesKey)|collapsed|neverBuilt|STUDIO_LIVE_STALE_DAYS|MATCH_BASELINE_DAYS)$/.test(e) || /^r\.namesKey \?/.test(e) || /^names\.(length|join)\b/.test(e), e).toBe(true);
    expect(fn).toMatch(/const names = r\.names \? watchNameLines\(r\.names\) : \[\];/);
    expect(src).not.toMatch(/console\.(log|error|warn)\([^)]*report\.body/);
    expect(src).toMatch(/Bucket: PRIVATE, Key: healthKey\(slug\)/);
    expect(src).toMatch(/if \(!dryRun\) for \(const \[slug, rows\] of healthBySlug\)/);
    expect(src).toMatch(/if \(!dryRun\) \{\n\s*writeFileSync\(join\(work, 'watch\.md'\)/);
  });

  it('switches the pointer only after every file is up, and deletes only under its own prefix', () => {
    expect(src.indexOf('Key: STUDIO_LIVE_POINTER')).toBeGreaterThan(src.indexOf('for (const f of b.files)'));
    expect(src).toMatch(/startsWith\('studio-live\/runs\/'\)/);
  });

  it('the workflow uploads no artifact, saves no cache (CIV-6350: restores only the Live refresh archive), and schedules only behind STUDIO_LIVE_DAILY', () => {
    const wf = readFileSync(resolve(__dirname, '../../.github/workflows/studio-live-refresh.yml'), 'utf8');
    expect(wf).not.toMatch(/upload-artifact|actions\/cache\/save|actions\/cache@/);
    // CIV-6350: it may restore only live-report-refresh.yml's archive cache (positions the public refresh already fetched).
    expect([...wf.matchAll(/uses: actions\/cache\/restore@\S+(?: # \S+)?\n\s+with:\n\s+path: (.+)/g)].map(m => m[1])).toEqual(['${{ runner.temp }}/live-data/archive']);
    expect(wf).toContain("(github.event_name != 'schedule' && !inputs.scheduled) || vars.STUDIO_LIVE_DAILY == '1'");
    expect(wf).toMatch(/refs\/heads\/main/);
  });

  it('a backup schedule runs only when the day\'s refresh hasn\'t succeeded yet (CIV-2177)', () => {
    const wf = readFileSync(resolve(__dirname, '../../.github/workflows/studio-live-refresh.yml'), 'utf8');
    // CIV-6370: the Cloudflare cron starts it at 11:50, 14:50 and 19:50 UTC as a scheduled run, after the Live report's :20.
    expect(wf).not.toMatch(/^\s+- cron:/m);
    expect(TIMED_JOBS.find(j => j.workflow === 'studio-live-refresh.yml')).toMatchObject({ minute: 50, hours: [11, 14, 19], inputs: { mode: 'publish', scheduled: 'true' } });
    expect(wf).toContain('if [ "$GITHUB_EVENT_NAME" != "schedule" ] && [ "$SCHEDULED" != "true" ]; then');
    // #1807: a dry run runs the same job, so only a run titled as a publish counts.
    expect(wf).toContain("scripts/ci/refresh-last-success.sh studio-live-refresh.yml studio-live '(publish)' \"Today's refresh is done\" || true");
    expect(wf).toContain("run-name: Studio Live refresh (${{ github.event_name == 'schedule' && 'publish' || inputs.mode }})");
    expect(wf).toMatch(/  studio-live:\n    needs: gate\n    if: needs\.gate\.outputs\.run == 'true' && /);
  });
});
