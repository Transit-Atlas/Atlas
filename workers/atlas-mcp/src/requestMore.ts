/**
 * CIV-4354: asking for more Atlas Studio use, two ways that file the same request:
 * - the request_more_use tool, so the person can ask from inside their AI app (Ryan, via Questions, 2026-12-06: people
 *   should be able to ask for more from inside the AI app); it works even when the link is over its limit;
 * - a short form on the MCP server's own address (/more/<ref>), the fallback the limit answer links to (the MCP page is
 *   internal, so testers can't reach it).
 * Each request becomes a Linear item for Ryan to approve, never a raise by itself; once he approves, the link's "Calls a
 * day" is raised on the MCP page. An open request for the same link is not filed twice.
 *
 * The person is asked only what they use Atlas Studio for (Ryan, 2026-12-06: no "link", "calls" or "in any 24 hours" in
 * what they read, and he dropped a "how many questions a day" field as not user friendly); Ryan sets the new cap.
 */
import { LinearClient } from '../../../shared/linearClient';
import { countText } from '../../../shared/numberText';
import { CONTEXT_LINE_COLOUR, FALLBACK_GREY, TEXT_ON_DARK, TEXT_ON_LIGHT } from '../../../shared/rules/colours';

import { MCP_SERVER_TITLE } from '../../../shared/pageNames';
export const REQUEST_MORE_TOOL_NAME = 'request_more_use';
/** CIV-7394: a request for more use never counts toward the daily limit it asks about. On the calls table's tool column. */
export const NOT_A_REQUEST_SQL = `tool <> '${REQUEST_MORE_TOOL_NAME}'`;

export const REQUEST_MORE_COPY = {
  title: `Ask for more ${MCP_SERVER_TITLE} use`,
  intro: `Tell us what you use ${MCP_SERVER_TITLE} for, and we’ll look at giving you more.`,
  reason: `What are you using ${MCP_SERVER_TITLE} for?`,
  contact: 'Email, if you would like a reply (optional)',
  // Ryan's words, approved word for word (2026-12-06). Kept true by deleteAnsweredEmails: the email sits only in its own
  // comment on the request's Linear item, deleted once the item is Done or Canceled; the call log stores "(given)".
  emailNote: 'Your email is only used to reply to this request and will be deleted afterwards.',
  send: 'Send request',
  sent: 'Thanks. We’ve got your request and will look at it soon. Your limit stays the same until then.',
  already: 'We already have a request from you. We’ll look at it soon.',
  failed: 'Your request couldn’t be sent. Please try again later.',
  invalid: `Give a few words on what you use ${MCP_SERVER_TITLE} for.`,
  unknown: 'This page is not valid.',
} as const;
const C = REQUEST_MORE_COPY;

export const REQUEST_LIMITS = { reason: 1000, contact: 200 } as const;

/** Where requests are filed: Ryan decides them (Waiting on Ryan), Claude raises the cap. */
export const REQUEST_ISSUE = { teamKey: 'CIV', project: 'Atlas', state: 'Waiting on Ryan', labels: ['Claude'] } as const;
export const requestIssueTitle = (link: string) => `More ${MCP_SERVER_TITLE} use for ${link}`;

export interface RequestLink { name: string; cap: number; used: number }
export interface MoreRequest { reason: string; contact: string; via: 'tool' | 'form' }

/** The fields, checked (from the form or the tool's arguments); null when the reason is missing. */
export function parseRequest(get: (key: string) => unknown, via: MoreRequest['via']): MoreRequest | null {
  const reason = String(get('reason') ?? '').trim().slice(0, REQUEST_LIMITS.reason);
  const contact = String(get('contact') ?? '').trim().slice(0, REQUEST_LIMITS.contact);
  return reason ? { reason, contact, via } : null;
}

export function requestDescription(link: RequestLink, r: MoreRequest): string {
  return [
    `A tester asked for more ${MCP_SERVER_TITLE} use ${r.via === 'tool' ? 'from inside their AI app (the request_more_use tool)' : 'through the form'} (CIV-4354).`,
    '',
    `- Link: ${link.name}`,
    `- Limit now: ${countText(link.cap)} tool calls in any 24 hours (${countText(link.used)} used in the last 24 hours)`,
    `- What for: ${r.reason}`,
    `- Reply to: ${r.contact ? 'in the comment below, deleted automatically once this item is Done or Canceled' : 'not given'}`,
    '',
    'Ryan: approve (with the number of calls a day) or decline. Claude then sets the link\'s "Calls a day" on the MCP page.',
  ].join('\n');
}

/** Files the request, unless an open one for the link exists. */
export async function fileRequest(client: LinearClient, link: RequestLink, r: MoreRequest): Promise<'filed' | 'already'> {
  const title = requestIssueTitle(link.name);
  const open = await client.query<{ issues: { nodes: { id: string }[] } }>(
    `query($title: String!, $team: String!) { issues(first: 1, filter: { title: { eq: $title }, team: { key: { eq: $team } }, state: { type: { nin: ["completed", "canceled"] } } }) { nodes { id } } }`,
    { title, team: REQUEST_ISSUE.teamKey },
  );
  if (open.issues.nodes.length) return 'already';
  const issue = await client.createIssue({ ...REQUEST_ISSUE, labels: [...REQUEST_ISSUE.labels], title, description: requestDescription(link, r) });
  // The email gets its own comment, so deleting it later removes it whole (never left in the description's edit history).
  if (r.contact) await client.addComment(issue.id, `${EMAIL_COMMENT_PREFIX}${r.contact}\n\n${EMAIL_COMMENT_NOTE}`);
  return 'filed';
}

/** The comment that holds a request's email starts with this; the daily cleanup finds it by it. */
export const EMAIL_COMMENT_PREFIX = 'Reply to: ';
const EMAIL_COMMENT_NOTE = '(This comment is deleted automatically once this item is Done or Canceled: the person was told their email would be deleted after the reply.)';
export const EMAIL_REMOVED = '(email deleted)';
const REQUEST_TITLE_START = requestIssueTitle('');

type AnsweredRaw = { issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { id: string; identifier: string; description: string | null; comments: { nodes: { id: string; body: string }[] } }[] } };

/**
 * CIV-4354: deletes the email from every answered request (Done or Canceled), run once a day by the Worker's cron so it
 * never depends on anyone remembering. The email's own comment is deleted; anywhere else it was copied on the item (the
 * description or another comment) it is replaced with "(email deleted)". Returns how many emails were deleted.
 */
export async function deleteAnsweredEmails(client: LinearClient, maxPages = 10): Promise<number> {
  let deleted = 0;
  let after: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const d: AnsweredRaw = await client.query<AnsweredRaw>(
      `query($start: String!, $team: String!, $after: String) { issues(first: 50, after: $after, filter: { title: { startsWith: $start }, team: { key: { eq: $team } }, state: { type: { in: ["completed", "canceled"] } } }) { pageInfo { hasNextPage endCursor } nodes { id identifier description comments(first: 100) { nodes { id body } } } } }`,
      { start: REQUEST_TITLE_START, team: REQUEST_ISSUE.teamKey, after },
    );
    for (const issue of d.issues.nodes) {
      const held = issue.comments.nodes.filter(c => c.body.startsWith(EMAIL_COMMENT_PREFIX));
      for (const c of held) {
        const email = c.body.slice(EMAIL_COMMENT_PREFIX.length).split('\n')[0].trim();
        await client.query('mutation($id: String!) { commentDelete(id: $id) { success } }', { id: c.id });
        deleted++;
        if (!email) continue;
        for (const other of issue.comments.nodes) {
          if (other.id !== c.id && other.body.includes(email)) await client.query('mutation($id: String!, $body: String!) { commentUpdate(id: $id, input: { body: $body }) { success } }', { id: other.id, body: other.body.split(email).join(EMAIL_REMOVED) });
        }
        if (issue.description?.includes(email)) await client.query('mutation($id: String!, $d: String!) { issueUpdate(id: $id, input: { description: $d }) { success } }', { id: issue.id, d: issue.description.split(email).join(EMAIL_REMOVED) });
      }
    }
    if (!d.issues.pageInfo.hasNextPage) break;
    after = d.issues.pageInfo.endCursor;
  }
  return deleted;
}

export type SubmitOutcome = 'filed' | 'already' | 'failed';

/** Files the request with the Worker's Linear key; 'failed' (logged) when the key is missing or Linear errs. */
export async function submitRequest(apiKey: string | undefined, link: RequestLink, r: MoreRequest, log: (msg: string) => void = m => console.error(m)): Promise<SubmitOutcome> {
  if (!apiKey) { log(JSON.stringify({ error: 'LINEAR_API_KEY_MCP_REQUESTS is not set; a request for more use was not filed', tester: link.name })); return 'failed'; }
  try {
    return await fileRequest(new LinearClient(apiKey), link, r);
  } catch (e) {
    log(JSON.stringify({ error: `request for more use not filed: ${e instanceof Error ? e.message : String(e)}`, tester: link.name }));
    return 'failed';
  }
}

/** The tool, shown in tools/list on the hosted server only (the Mac's own server has no limit). */
export const REQUEST_MORE_TOOL = {
  name: REQUEST_MORE_TOOL_NAME,
  title: `Ask for more ${MCP_SERVER_TITLE} use`,
  description: `Send the Atlas team a request for more ${MCP_SERVER_TITLE} use when the person asks for it (for example after Atlas said they hit their limit). Ask the person first what they use ${MCP_SERVER_TITLE} for, and for an email only if they want a reply; never fill these in yourself. It sends a request for a person to review; it does not raise the limit, and it works even when the limit is reached.`,
  inputSchema: {
    type: 'object',
    properties: {
      reason: { type: 'string', maxLength: REQUEST_LIMITS.reason, description: `What the person uses ${MCP_SERVER_TITLE} for, in their own words.` },
      contact: { type: 'string', maxLength: REQUEST_LIMITS.contact, description: `An email for a reply, only if the person gives one. Tell them: "${REQUEST_MORE_COPY.emailNote}"` },
    },
    required: ['reason'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
} as const;

/** What the tool says back, for the assistant to pass on; the form link is the fallback when sending fails. */
export function requestToolText(outcome: SubmitOutcome | 'invalid' | 'busy', formUrl: string): string {
  switch (outcome) {
    case 'filed': return "The request is sent. The Atlas team looks at each one; the person's limit stays the same until then.";
    case 'already': return 'Atlas already has an open request from this person, so this one was not sent again. The Atlas team will look at it soon.';
    case 'invalid': return `Ask the person what they use ${MCP_SERVER_TITLE} for, then call this again with their answer.`;
    case 'busy': return `Too many requests in a short time. The person can try again in a minute, or use this page instead: ${formUrl}`;
    case 'failed': return `The request couldn't be sent. The person can use this page instead: ${formUrl}`;
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

/** The form, or the page after sending it (message only). */
export function requestPage(opts: { message?: string; status?: number } = {}): Response {
  const body = opts.message != null
    ? `<p>${escapeHtml(opts.message)}</p>`
    : `<p>${escapeHtml(C.intro)}</p>
<form method="post">
<label>${escapeHtml(C.reason)}<textarea name="reason" maxlength="${REQUEST_LIMITS.reason}" rows="4" required></textarea></label>
<label>${escapeHtml(C.contact)}<input name="contact" type="email" maxlength="${REQUEST_LIMITS.contact}"><small>${escapeHtml(C.emailNote)}</small></label>
<button type="submit">${escapeHtml(C.send)}</button>
</form>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(C.title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:${TEXT_ON_LIGHT}}label{display:block;margin:1rem 0;font-weight:600}small{display:block;margin-top:.35rem;font-weight:400;color:${CONTEXT_LINE_COLOUR}}input,textarea{display:block;width:100%;margin-top:.35rem;padding:.5rem;font:inherit;font-weight:400;border:1px solid ${FALLBACK_GREY};border-radius:6px;box-sizing:border-box}button{padding:.55rem 1rem;font:inherit;border:0;border-radius:6px;background:${TEXT_ON_LIGHT};color:${TEXT_ON_DARK};cursor:pointer}</style>
</head><body><h1>${escapeHtml(C.title)}</h1>${body}</body></html>`;
  return new Response(html, { status: opts.status ?? 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
