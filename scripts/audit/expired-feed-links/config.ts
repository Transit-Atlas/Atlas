// Spending caps, model and prices, and the issue and marker names (CIV-4158: split out of find-expired-feed-links.ts).
import { CACHE_WRITE_MULTIPLIER, PRICES, SONNET_MODEL } from '../../agents/lib/claude';
// Spending caps for one run. Web search is billed per search and every search result is read as
// input tokens, so these three numbers bound what a run can cost.
/** Agencies looked up per run. The starting point moves each week; the rest are counted in the comment. */
export const MAX_AGENCIES_PER_RUN = 40;
/** Web searches Claude may run for one agency. */
export const MAX_SEARCHES_PER_AGENCY = 5;
/** Output tokens (thinking included) per Claude request. */
export const MAX_OUTPUT_TOKENS = 4096;
/** Claude requests per agency: the first one plus continuations of a paused search turn. */
export const MAX_REQUESTS_PER_AGENCY = 3;
/** Agencies looked up at the same time. */
export const AGENCY_CONCURRENCY = 2;
/**
 * Hard time cap for the lookups. At this point requests still running are stopped and their
 * agencies are left for next week. Well inside the workflow step's 30-minute timeout.
 */
export const MAX_RUN_MINUTES = 20;
/** A suggested zip is only opened when it is at most this big. */
export const MAX_ZIP_CHECK_BYTES = 25 * 1024 * 1024;
/** A file inside a suggested zip is only read while it unpacks to at most this much. */
export const MAX_UNZIPPED_ENTRY_BYTES = 50 * 1024 * 1024;
/** Redirects followed when checking a link. Every hop must itself be a public http(s) link. */
export const MAX_REDIRECTS = 5;
/** Longest link accepted from the model, so the comment stays far below GitHub's size limit. */
export const MAX_URL_LENGTH = 500;
/** Pages the model may list as "looked at" for one agency. More are dropped. */
export const MAX_CHECKED_URLS = 3;
/** Longest comment posted. GitHub rejects a comment over 65,536 characters. */
export const MAX_COMMENT_CHARS = 60_000;
/** Sonnet 5.5: reliable at judging official sources, at a fraction of the Opus price. */
export const MODEL = SONNET_MODEL;
/**
 * List prices used for the cost estimate in the log, in US dollars: MODEL's tokens per million (from the agents'
 * PRICES), and web search per search ($10 per 1,000), which PRICES doesn't hold.
 */
export const PRICE_USD = {
  inputPerMTok: PRICES[MODEL].input,
  outputPerMTok: PRICES[MODEL].output,
  cacheReadPerMTok: PRICES[MODEL].cacheRead,
  cacheWritePerMTok: PRICES[MODEL].input * CACHE_WRITE_MULTIPLIER,
  perSearch: 0.01,
};

export const ISSUE_TITLE = 'Agencies on expired timetables';
export const MARKER = 'expired-feed-link-finder';
export const LINK_CHECK_TIMEOUT_MS = 30_000;
