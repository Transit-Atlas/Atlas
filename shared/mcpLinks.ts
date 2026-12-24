/**
 * CIV-4237 (CIV-4228's plan, approved by Ryan): each hosted MCP link's kind and its rows, kept on the link's record in the
 * MCP database and set on the MCP page. No link is named here or anywhere else in code.
 *
 * A link's kind sets only how long its calls are kept: an Internal link's (our own chats and checks) forever, an Agency or
 * Tester link's for MCP_CALL_LOG_RETENTION_MONTHS after each call. It grants nothing.
 * A row is one city and the data kinds it opens for that link. Rows are stored and shown now; the access check that reads
 * them is CIV-4238.
 */
/** CIV-4927 (Ryan: "rename Outside tester to External then put it beside Internal"): the order the tabs and pills show. */
export const MCP_LINK_KINDS = ['internal', 'tester', 'agency'] as const;
export type McpLinkKind = typeof MCP_LINK_KINDS[number];
/** A new link's kind unless the page picks another. */
export const MCP_LINK_KIND_DEFAULT: McpLinkKind = 'tester';
/** The kind whose calls are never deleted, and the only kind whose full link is stored (Ryan: "for internal ones at least we should store the actual url maybe too"). */
export const MCP_LINK_KIND_KEPT: McpLinkKind = 'internal';
/** The kind whose calls the MCP page lists one by one (Ryan: "seeing what a transit agency employee actually used the MCP for would be useful"). */
export const MCP_LINK_KIND_AGENCY: McpLinkKind = 'agency';
export const isMcpLinkKind = (v: unknown): v is McpLinkKind => typeof v === 'string' && (MCP_LINK_KINDS as readonly string[]).includes(v);

/**
 * CIV-4992 (Ryan, 2026-12-10: "Should we add an ability to make links expire after x days", picked 1): a new link's expiry, in
 * days from when it is made: 30 for External and Agency links, none for Internal. The Generate page can pick another.
 * A link with no expiry (every link made before this) never expires.
 */
export const MCP_LINK_EXPIRY_DAYS_DEFAULT: Record<McpLinkKind, number | null> = { internal: null, tester: 30, agency: 30 };
/** The expiries the Generate page offers, in days (null: never). */
export const MCP_LINK_EXPIRY_CHOICES: readonly (number | null)[] = [null, 7, 30, 90];
/** When a link made at `madeAt` with `days` to run stops working (ISO), or null for no expiry. */
export const mcpLinkExpiresAt = (madeAt: Date, days: number | null | undefined): string | null =>
  days == null || !(days > 0) ? null : new Date(madeAt.getTime() + days * 86_400_000).toISOString();
/** Whether a link with this expiry (ISO, or null) has stopped working at `now`. */
export const mcpLinkExpired = (expiresAt: string | null | undefined, now: Date): boolean => expiresAt != null && Date.parse(expiresAt) <= now.getTime();
/** What an expired link answers (Ryan's spec on CIV-4992: refused with "this link has expired"). */
export const MCP_LINK_EXPIRED_MESSAGE = 'This link has expired.';

/** The data kinds a row can open (CIV-4228's plan: schedules, History, Live now and Live past). */
export const MCP_DATA_KINDS = ['schedules', 'history', 'live-now', 'live-past'] as const;
export type McpDataKind = typeof MCP_DATA_KINDS[number];
/** The data kinds named in `v` (a list), in MCP_DATA_KINDS order, unknown ones and repeats dropped. */
export const mcpDataKindsOf = (v: unknown): McpDataKind[] => (Array.isArray(v) ? MCP_DATA_KINDS.filter(k => v.includes(k)) : []);

/** One row on a link: a city and the data kinds it opens there. */
export interface McpLinkRow { id: number; city: string; kinds: McpDataKind[] }
/** A city as typed on the page: up to 80 characters, trimmed. */
export const MCP_ROW_CITY_MAX = 80;

/**
 * A link's name: up to 60 letters, numbers, spaces, dots, dashes, underscores or brackets. CIV-5021: brackets for the
 * test-link pattern Ryan OK'd ("API test (CIV-4963)", CIV-4927).
 */
export const MCP_LINK_NAME = /^[A-Za-z0-9 ._()-]{1,60}$/;
/** What the link store says when a name breaks MCP_LINK_NAME. */
export const MCP_LINK_NAME_ERROR = 'Give a name of up to 60 letters, numbers, spaces, dots, dashes, underscores or brackets.';

/** A change the MCP page asks of the local API (local-api/mcp-testers.ts), sent as a JSON body. */
export type McpLinkChange =
  | { action: 'make'; name: string; kind: McpLinkKind; dailyCap?: number | null; expiresDays?: number | null }
  | { action: 'stop'; name: string }
  | { action: 'settings'; name: string; kind?: McpLinkKind; dailyCap?: number | null; link?: string; automated?: boolean }
  | { action: 'rename'; name: string; to: string }
  | { action: 'addRow'; name: string; city: string; kinds: McpDataKind[] }
  | { action: 'removeRow'; name: string; id: number };

/**
 * CIV-5974 (Ryan, 2026-12-15, on the Agency tab: "internal questions shouldnt count right here"; on MCP Analytics: "Then
 * this too should be external only right"): a call our own checks make sends this header with "1", and the hosted MCP logs
 * it as a check (calls.internal_check). It is never guessed from the question. Checks stay in the table but out of every
 * read of calls: a link's counts, daily cap and call log, the Agency and Testing lists, and MCP Analytics. Only an
 * Internal link's check is logged as a check (isInternalCheckFor).
 */
export const MCP_CHECK_HEADER = 'x-atlas-check';
export const isInternalCheck = (headers: Headers): boolean => headers.get(MCP_CHECK_HEADER) === '1';
/** Whether a call carrying the check header is logged as a check: only on an Internal link; a call on any other link is logged as a normal call. */
export const isInternalCheckFor = (headers: Headers, kind: string | null | undefined): boolean => kind === MCP_LINK_KIND_KEPT && isInternalCheck(headers);
/** CIV-5974: the SQL condition every read of calls carries, so a check is never counted; `alias` is the calls table's alias, if any. */
export const countedCall = (alias = 'c'): string => `COALESCE(${alias ? `${alias}.` : ''}internal_check, 0) = 0`;

/**
 * CIV-5775: the questions people on External links asked, newest first, for MCP Analytics and the Questions page (CIV-5772,
 * Ryan's spec "listing every asked question": read a page of MCP_EXTERNAL_QUESTIONS_SHOWN at a time, by offset): one row per question (its ID on
 * one UTC day, on one link; a blank ID is no question, #1706), with its words as the assistant last sent them. Internal
 * links are left out (CIV-5774: a link's group is its kind; they go on Testing).
 */
export const MCP_EXTERNAL_QUESTIONS_SHOWN = 50;
export const EXTERNAL_QUESTIONS_SQL = `SELECT MIN(c.at) AS at, c.tester, MAX(c.question) AS question, COUNT(*) AS calls FROM calls c JOIN testers t ON t.name = c.tester WHERE ${countedCall()} AND COALESCE(t.kind, '') != '${MCP_LINK_KIND_KEPT}' AND TRIM(COALESCE(c.question_id, '')) != '' GROUP BY c.tester, substr(c.at, 1, 10), c.question_id ORDER BY at DESC, c.tester, c.question_id LIMIT ? OFFSET ?`;
export interface McpExternalQuestion { at: string; tester: string; question: string | null; calls: number }
/** CIV-5772: one page of them; `more` is true when older questions follow (absent from a server before paging: no more). */
export interface McpExternalQuestionPage { questions: McpExternalQuestion[]; more?: boolean }
/** CIV-5772: a request's offset, a whole number from 0. */
export const offsetOf = (raw: string | null): number => Math.max(0, Math.floor(Number(raw ?? 0)) || 0);
/** CIV-6673 (#2456): an admin log's ?limit=, held to 1..max; a missing or non-number one (?limit=abc) is `fallback`, never NaN to D1. */
export const limitOf = (raw: string | null, fallback: number, max: number): number => {
  const n = raw == null || raw.trim() === '' ? NaN : Math.floor(Number(raw));
  return Math.min(max, Math.max(1, Number.isFinite(n) ? n : fallback));
};
/** CIV-5772: a page from rows read with LIMIT `limit + 1`: the first `limit`, and whether one more was there. */
export const externalQuestionPage = <T>(rows: readonly T[], limit: number): { questions: T[]; more: boolean } =>
  ({ questions: rows.slice(0, limit), more: rows.length > limit });

/** How many of the Agency links' latest calls the MCP page lists. */
export const MCP_AGENCY_CALLS_SHOWN = 100;
/** One Agency link's call, as the MCP page lists it: the question, the tool, the answer and when. */
export interface McpAgencyCall { id: number; at: string; tester: string; tool: string; question: string | null; ok: number; result: string }
