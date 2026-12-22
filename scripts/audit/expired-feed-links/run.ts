import { todayUtcYmd } from '../../../shared/feedAvailability';
import { recordSpendRecords, runUrlFromEnv } from '../../agents/lib/spend.js';
import { spendDayOfYmd } from '../../../shared/apiSpend.js';
import { AGENCY_CONCURRENCY, ISSUE_TITLE, MAX_AGENCIES_PER_RUN, MAX_RUN_MINUTES, MODEL } from './config';
import { rotateForWeek } from './dates';
import { expiredAgencies } from './agencies';
import { createClaudeAsk } from './claudeAsk';
import { findOpenIssue, formatComment, hasFinderCommentThisWeek } from './comment';
import { findForAgency } from './lookup';
import { estimatedCostUsd, runTotalLines } from './usage';
import type { AgencyResult, AskModel, AskStats, FetchLike, GhRunner, IndexAgency } from './types';

export interface RunOptions {
  env: Record<string, string | undefined>;
  agencies: IndexAgency[];
  dryRun?: boolean;
  /** Check at most this many agencies (--limit). Never more than MAX_AGENCIES_PER_RUN. */
  limit?: number;
  today?: string;
  gh: GhRunner;
  /** Built only once a lookup is certain to happen, so nothing touches the API before that. */
  createAsk?: () => AskModel;
  fetchImpl?: FetchLike;
  log?: (line: string) => void;
  now?: () => number;
  /** Hard time cap for the lookups, in milliseconds. Defaults to MAX_RUN_MINUTES. */
  maxRunMs?: number;
}

export type RunOutcome = 'no-key' | 'none-expired' | 'no-open-issue' | 'already-commented' | 'all-failed' | 'dry-run' | 'posted';

/** The whole job. Posts at most one comment; every "do nothing" path returns before any model call. */
export async function runLinkFinder(options: RunOptions): Promise<RunOutcome> {
  const { env, gh, dryRun = false, today = todayUtcYmd(), fetchImpl = fetch, log = console.log, now = Date.now } = options;
  if (!env.ANTHROPIC_API_KEY?.trim()) {
    log('ANTHROPIC_API_KEY is not set: skipping the expired-timetable link finder.');
    return 'no-key';
  }
  const expired = expiredAgencies(options.agencies, options.today);
  if (expired.length === 0) {
    log('No public agency is on an expired timetable: nothing to look up.');
    return 'none-expired';
  }
  let issue: number | null = null;
  if (!dryRun) {
    issue = findOpenIssue(gh);
    if (issue == null) {
      log(`No open "${ISSUE_TITLE}" issue: nothing to do.`);
      return 'no-open-issue';
    }
    const comments = JSON.parse(gh(['issue', 'view', String(issue), '--json', 'comments']) || '{}') as { comments?: Array<{ body: string }> };
    if (hasFinderCommentThisWeek((comments.comments ?? []).map(c => c.body), today)) {
      log(`Issue #${issue} already has a link finder comment from this week: nothing to do.`);
      return 'already-commented';
    }
  }

  const baseAsk = options.createAsk ? options.createAsk() : createClaudeAsk(undefined, today);
  // Every lookup's usage is kept for the run total in the log.
  const usage: AskStats[] = [];
  const askModel: AskModel = (agency, signal, onStats) => baseAsk(agency, signal, stats => { usage.push(stats); onStats?.(stats); });
  const limit = options.limit == null ? undefined : Math.max(1, Math.min(Math.floor(options.limit), MAX_AGENCIES_PER_RUN));
  const queue = rotateForWeek(expired, today).slice(0, limit ?? MAX_AGENCIES_PER_RUN);
  const maxRunMs = options.maxRunMs ?? MAX_RUN_MINUTES * 60_000;
  const deadline = now() + maxRunMs;
  // The time cap is hard: at the deadline the signal stops requests still running, and the run
  // moves on without waiting for them. Their agencies count as not checked this week.
  const cap = new AbortController();
  const capReached = new Promise<null>(resolve => cap.signal.addEventListener('abort', () => resolve(null), { once: true }));
  const timer = setTimeout(() => cap.abort(), maxRunMs);
  const results = new Map<string, AgencyResult>();
  const worker = async () => {
    for (let agency = queue.shift(); agency && !cap.signal.aborted && now() < deadline; agency = queue.shift()) {
      const result = await Promise.race([findForAgency(agency, askModel, fetchImpl, today, log, cap.signal), capReached]);
      if (result === null || cap.signal.aborted) return;
      results.set(agency.slug, result);
      log(`${agency.slug}: ${result.kind}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: AGENCY_CONCURRENCY }, worker));
  } finally {
    clearTimeout(timer);
  }
  if (cap.signal.aborted) log(`Time cap of ${Math.round(maxRunMs / 60_000)} minutes reached: the agencies not finished are left for next week.`);
  if (usage.length) {
    runTotalLines(usage).forEach(line => log(line));
    const sum = (pick: (s: (typeof usage)[number]) => number) => usage.reduce((n, s) => n + pick(s), 0);
    recordSpendRecords([{
      // CIV-6389: `today` is YYYYMMDD; the record's day is YYYY-MM-DD, or Atlas-Internal skips the line as malformed.
      date: spendDayOfYmd(today), job: 'link-finder', model: MODEL,
      inputTokens: sum(s => s.inputTokens), outputTokens: sum(s => s.outputTokens),
      cacheReadTokens: sum(s => s.cacheReadTokens), cacheWriteTokens: sum(s => s.cacheWriteTokens),
      costUsd: Number(estimatedCostUsd(usage).toFixed(6)), runUrl: runUrlFromEnv(),
    }]);
  }

  const checked = expired.filter(a => results.has(a.slug)).map(agency => ({ agency, result: results.get(agency.slug)! }));
  if (checked.every(({ result }) => result.kind === 'error')) {
    log('Every lookup failed (see above): not posting a comment.');
    return 'all-failed';
  }
  const comment = formatComment(checked, today, expired.length - checked.length, limit);
  if (dryRun) {
    log(comment);
    return 'dry-run';
  }
  gh(['issue', 'comment', String(issue), '--body-file', '-'], comment);
  log(`Posted link finder results for ${checked.length} agencies on issue #${issue}.`);
  return 'posted';
}
