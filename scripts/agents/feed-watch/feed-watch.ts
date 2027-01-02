/**
 * CIV-4026: feed watch. After a feed refresh's release gate (CIV-3979), for each agency held because routes riders
 * have now would be gone, read the new feed's own routes, trips and calendars for those routes and have Claude explain
 * the loss in plain words. A clear publisher error becomes a Linear task for Instinct holding the draft email; a real
 * loss (or anything unclear) becomes one Linear item for Ryan's Questions queue with the proof.
 * CIV-5852: each line also carries the gate's pause-vs-loss tree reading (evidence.ts), shown as its own note in the
 * item's proof; the tree decides pause/loss/escalate in code, not in Claude's verdict.
 *
 * It never approves, allows or lifts a hold: the gate decides, and only a person passes --allow.
 * Agencies the gate itself sorted 'publisher' are skipped: publisher-email-issues.ts already files their email.
 *
 *   npx tsx scripts/agents/feed-watch/feed-watch.ts <tmp/release-diff/<run>.json> [--dry-run | --test]
 *
 * --test (feed-watch-test.yml, a hand-made report): files its item as a "[feed-watch test]" Todo, never to Ryan or Instinct.
 *
 * Needs ANTHROPIC_API_KEY_FEED_WATCH and LINEAR_API_KEY_FEED_WATCH (not with --dry-run, which prints the evidence
 * and makes no call). Atlas is a public repo: the log and job summary carry only slugs, counts, Linear IDs and cost.
 */
import '../../../shared/count-reads.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import type { GateReport } from '../../../pipeline/releaseDiff.js';
import { isEntryPoint } from '../../../pipeline/historyPublishLib.js';
import { downloadFeedBuffer } from '../../../pipeline/downloadFeed.js';
import { agencyTodayYmd } from '../../../shared/feedAvailability.js';
import { hasLeakedMarkup, runAgent, SONNET_MODEL, type RunAgentResult } from '../lib/claude.js';
import { LINEAR_PROJECT, LINEAR_TEAM, LinearClient } from '../../../shared/linearClient.js';
import { runSummaryLines, writeSummary } from '../lib/summary.js';
import { recordSpend } from '../lib/spend.js';
import { lineEvidence, readTables, heldFeedTargets, type FeedEvidence, type WatchTarget } from './evidence.js';

/** Caps: agencies per run, turns and output tokens per agency, and dollars per run. */
export const LIMITS = { agencies: 5, maxTurns: 1, maxTokensPerTurn: 2_000, runBudgetUsd: 1 } as const;
export const MODEL = SONNET_MODEL;

export type Verdict = 'publisher-error' | 'real-loss' | 'unclear';
export interface Finding {
  verdict: Verdict;
  /** Two or three plain sentences for Ryan: what riders would lose and why the feed says so. */
  summary: string;
  lines: Array<{ line: string; explanation: string }>;
  /** Only with 'publisher-error': the email to the publisher. */
  email: { subject: string; body: string } | null;
}

export const FINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'summary', 'lines', 'email'],
  properties: {
    verdict: { type: 'string', enum: ['publisher-error', 'real-loss', 'unclear'] },
    summary: { type: 'string' },
    lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['line', 'explanation'], properties: { line: { type: 'string' }, explanation: { type: 'string' } } } },
    email: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['subject', 'body'], properties: { subject: { type: 'string' }, body: { type: 'string' } } }] },
  },
} as const;

export const SYSTEM = `You check why routes would vanish from Atlas (transitatlas.fyi), a map of transit frequency built from agencies' published GTFS feeds. Atlas's release gate held an agency's new feed because routes on the map now are missing from it. You get the gate's flags and the new feed's own facts for each missing route: whether routes.txt still lists it, its trips, and the calendars serving those trips (calendar.txt dates and weekdays, calendar_dates additions from today on).

Each line's facts also carry pauseLoss, the feed gate tree's own reading (CIV-5852): "pause" with a note like "pause until 20270111" means a dates-only calendar with a restart in this feed, "loss" means no restart and no later service, "escalate" means the tree does not settle it. Do not contradict a pause reading with a real-loss verdict.

Decide one verdict from those facts only:
- "publisher-error": the feed plainly contradicts itself, e.g. a route still listed with trips but every calendar serving it ended before today or before feed_end_date, or a calendar whose service id names a season or date range past its own end. Only when an email to the publisher could point at the exact rows.
- "real-loss": the feed is consistent with the route being discontinued: gone from routes.txt, or listed with no trips, and nothing contradicts that.
- "unclear": anything else, or facts that point both ways.

Write for a reader who is not an engineer: say what riders would lose and what in the feed shows it, with route names and dates. No guesses about causes outside the feed (budgets, detours, ridership). Never say the hold should be lifted or the drop allowed; a person decides that.
For "publisher-error" also write the email: short, polite, from the Atlas maintainer, naming the route, the calendar and its dates, and asking whether the end date is right. Otherwise email is null.
Answer by calling the submit_finding tool once, with plain sentences in every text field.`;

/** The tool Claude answers with (CIV-4062): its input is the finding, so text around the call can't mix in. */
export const ANSWER_TOOL = {
  name: 'submit_finding',
  description: 'Submit the verdict, summary, per-line explanations and (only for publisher-error) the email.',
  schema: FINDING_SCHEMA as unknown as Record<string, unknown>,
};

/** CIV-4062: the first text field holding leaked markup or JSON pieces, or null when the finding is clean. */
export function leakedField(f: Finding): string | null {
  if (hasLeakedMarkup(f.summary)) return 'summary';
  if ((f.lines ?? []).some(l => hasLeakedMarkup(l.line) || hasLeakedMarkup(l.explanation))) return 'lines';
  if (f.email && (hasLeakedMarkup(f.email.subject) || hasLeakedMarkup(f.email.body))) return 'email';
  return null;
}

/** The user message: the gate's flags and the feed's evidence, as JSON. */
export function promptFor(agencyName: string, target: WatchTarget, evidence: FeedEvidence, today: string): string {
  return JSON.stringify({
    agency: agencyName,
    slug: target.slug,
    today,
    gateFlags: target.flags.map(f => ({ flag: f.flag, message: f.message })),
    feed: evidence,
  }, null, 2);
}

/** A 'publisher-error' with no email is treated as unclear, so nothing reaches Instinct without a draft. */
export function settledVerdict(f: Finding): Verdict {
  return f.verdict === 'publisher-error' && !f.email ? 'unclear' : f.verdict;
}

/** The dedupe key, a visible footer line (search may not index HTML comments). */
export const markerFor = (slug: string, lines: readonly string[]) => `Feed watch key: feed-watch/${slug}/${[...lines].sort().join(',')}`;

function evidenceTable(evidence: FeedEvidence): string[] {
  const rows = ['| Route | In routes.txt | Trips | Calendars (service: dates, days, added dates from today) |', '|---|---|---|---|'];
  for (const l of evidence.lines) {
    const name = l.route ? `${l.route.shortName || l.route.id} ${l.route.longName}`.trim() : l.line;
    const cals = l.services.map(s => `${s.serviceId}: ${s.start ?? '?'}-${s.end ?? '?'} ${s.weekdays ?? 'dates only'}, +${s.addedFromToday}${s.lastAdded ? ` (last ${s.lastAdded})` : ''}`).join('; ') || 'none';
    rows.push(`| ${name.replace(/\|/g, '/')} | ${l.route ? 'yes' : 'no'} | ${l.trips} | ${cals.replace(/\|/g, '/')} |`);
  }
  return rows;
}

/** CIV-5883: feed holds go to Strategy first, not Ryan (Ryan, 2026-12-13: "a bunch of those questions … could have been
 * sent to Strategy with no input from me required"). Strategy asks Ryan only what it can't settle itself. */
const FEED_HOLD_LABELS = ['Claude', 'Chat: Strategy'];
const FEED_HOLD_STATE = 'Todo';

/** CIV-5852: the tree's reading per line, for the gate output proof. A pause always names its restart date. */
export function pauseVsLossLines(evidence: FeedEvidence): string[] {
  if (!evidence.lines.length) return [];
  return [
    '**Feed gate tree (CIV-5852):**', '',
    ...evidence.lines.map(l => l.pauseLoss.kind === 'pause'
      ? `- ${l.line}: ${l.pauseLoss.note}`
      : l.pauseLoss.kind === 'loss'
        ? `- ${l.line}: loss (no restart and no later service in this feed)`
        : `- ${l.line}: escalate (does not match the pause/loss tree cleanly)`),
    '',
  ];
}

/** CIV-8203: what fell, for a feed held with no lost route: trips first (they say most about service), then routes, then stops. */
export function whatFell(flags: WatchTarget['flags']): string {
  const drop = flags.find(f => f.flag === 'drop')?.message ?? '';
  const num = (n: string) => Number(n).toLocaleString('en-US');
  for (const [pattern, noun] of [[/(Weekday|Saturday|Sunday) departures (\d+) -> (\d+)/, 'trips'], [/\b()lines (\d+) -> (\d+)/, 'routes'], [/(Weekday|Saturday|Sunday) stopsServed (\d+) -> (\d+)/, 'stops served'], [/\b()stop(?:s|Points) (\d+) -> (\d+)/, 'stops']] as const) {
    // The gate lists the days in alphabetical order; Weekday is the one to name when it fell.
    const found = [...drop.matchAll(new RegExp(pattern, 'g'))];
    const [, day, before, after] = found.find(m => m[1] === 'Weekday') ?? found[0] ?? [];
    if (before) return `${[day === 'Weekday' ? 'weekday' : day, noun].filter(Boolean).join(' ')} would fall from ${num(before)} to ${num(after)}`;
  }
  const routes = /live has (\d+) routes/.exec(flags.find(f => f.flag === 'empty')?.message ?? '')?.[1];
  if (routes) return `routes would fall from ${num(routes)} to 0`;
  const modes = /^loses (.+?) \(/.exec(flags.find(f => f.flag === 'mode-lost')?.message ?? '')?.[1];
  return modes ? `would lose ${modes}` : `new feed held (${flags.map(f => f.flag).join(', ')})`;
}

/** The Linear item for one finding: Instinct's email task, or Strategy's question. */
export function feedWatchIssue(agencyName: string, target: WatchTarget, evidence: FeedEvidence, finding: Finding, runUrl?: string): { title: string; description: string; labels: string[]; state: string } {
  const verdict = settledVerdict(finding);
  const proof = [
    '**Proof (the new feed):**', '',
    `Feed ${evidence.feedStart ?? '?'} to ${evidence.feedEnd ?? '?'}${evidence.feedVersion ? `, version ${evidence.feedVersion}` : ''}.`, '',
    ...evidenceTable(evidence), '',
    ...pauseVsLossLines(evidence),
    '**Release gate:**', '',
    ...target.flags.map(f => `- ${f.flag}: ${f.message}`),
    ...(runUrl ? ['', `Run: ${runUrl}`] : []),
    '', markerFor(target.slug, target.lines),
  ];
  const perLine = finding.lines.map(l => `- ${l.line}: ${l.explanation}`);
  if (verdict === 'publisher-error' && finding.email) {
    return {
      title: `Email ${agencyName}: ${finding.email.subject}`,
      labels: ['Instinct'],
      state: 'Todo',
      description: [
        finding.summary, '',
        `**To:** ${evidence.contact ?? 'no contact in the feed\'s feed_info.txt; find the GTFS contact on the agency\'s site'}`, '',
        `**Subject:** ${finding.email.subject}`, '',
        '**Draft:**', '',
        ...finding.email.body.split('\n').map(line => `> ${line}`), '',
        'Atlas keeps showing the current data until a fixed feed lands. Send only after Ryan approves.', '',
        ...perLine, '',
        ...proof,
      ].join('\n'),
    };
  }
  const n = evidence.lines.length || target.lines.length;
  // CIV-8203: a feed can be held for a fall in trips with no route lost. Every check that held it needs its own allow.
  const allow = target.flags.map(f => `${target.slug}:${f.flag}`).join(' ');
  return {
    title: `${agencyName}: ${n ? `${n} route${n === 1 ? '' : 's'} would drop off the map` : whatFell(target.flags)}. Real loss?`,
    labels: FEED_HOLD_LABELS,
    state: FEED_HOLD_STATE,
    description: [
      finding.summary, '',
      ...perLine, '',
      `Atlas is holding ${agencyName}'s new feed${n ? ', so the map still shows these routes' : ''}.`, '',
      '1. Keep holding until the next feed (Recommended while unclear)',
      `2. Allow the drop${n ? ': the routes leave the map' : ''} (a refresh with allow \`${allow}\`)`, '',
      `Feed watch read it as: ${verdict === 'real-loss' ? 'a real loss' : 'unclear'}.`, '',
      ...proof,
    ].join('\n'),
  };
}

function agencyConfig(slug: string): { name: string; feedUrl: string | null; timezone: string | null } {
  const path = resolve(`config/agencies/${slug}.json`);
  if (!existsSync(path)) return { name: slug, feedUrl: null, timezone: null };
  const c = JSON.parse(readFileSync(path, 'utf8')) as { officialName?: string; commonName?: string; feedUrl?: string; lastFeedSourceUrl?: string; timezone?: string };
  return { name: c.commonName ?? c.officialName ?? slug, feedUrl: c.lastFeedSourceUrl ?? c.feedUrl ?? null, timezone: c.timezone ?? null };
}

async function main(): Promise<void> {
  const file = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!file) throw new Error('usage: feed-watch.ts <release-diff report .json> [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const test = process.argv.includes('--test');
  const report = JSON.parse(readFileSync(file, 'utf8')) as GateReport;
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const all = heldFeedTargets(report);
  const targets = all.filter(t => t.sort === 'ryan');
  const summary = [`## Feed watch`, '', `Held for a drop: ${all.length}; with the publisher already (gate's own email issue): ${all.length - targets.length}; read here: ${Math.min(targets.length, LIMITS.agencies)}${targets.length > LIMITS.agencies ? ` (cap ${LIMITS.agencies}; ${targets.length - LIMITS.agencies} left for the next run)` : ''}.`, ''];
  if (!targets.length) { writeSummary([...summary, 'Nothing to explain.']); return; }

  const linear = dryRun ? null : new LinearClient(process.env.LINEAR_API_KEY_FEED_WATCH ?? '');
  const client = dryRun ? null : new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY_FEED_WATCH });
  let spent = 0;
  const results: RunAgentResult[] = [];
  const outcome: string[] = ['| Agency | Verdict | Linear | Cost |', '|---|---|---|---|'];
  const runs: string[] = [];
  try {
    for (const target of targets.slice(0, LIMITS.agencies)) {
      if (spent >= LIMITS.runBudgetUsd) { outcome.push(`| ${target.slug} | skipped: run budget $${LIMITS.runBudgetUsd} reached | | |`); continue; }
      const cfg = agencyConfig(target.slug);
      if (!cfg.feedUrl) { outcome.push(`| ${target.slug} | skipped: no feed URL | | |`); continue; }
      let evidence: FeedEvidence;
      const today = agencyTodayYmd({ timezone: cfg.timezone });
      try {
        evidence = lineEvidence(await readTables(await downloadFeedBuffer(cfg.feedUrl)), target.lines, today);
      } catch {
        outcome.push(`| ${target.slug} | skipped: feed download or read failed | | |`);
        continue;
      }
      if (dryRun) { console.log(promptFor(cfg.name, target, evidence, today)); outcome.push(`| ${target.slug} | dry run | | |`); continue; }
      const existing = await linear!.findOpenIssueByText(markerFor(target.slug, target.lines));
      if (existing) { outcome.push(`| ${target.slug} | already filed | ${existing.identifier} | |`); continue; }
      // An open item already carrying the gate's own hold message for this agency (one filed by hand from the gate's
      // proof) gets the explanation as a comment instead of a second item.
      const gateMessage = target.flags.find(f => f.flag === 'line-lost')?.message;
      const gateItem = gateMessage ? await linear!.findOpenIssueByText(gateMessage) : null;
      let result: RunAgentResult;
      try {
        result = await runAgent({
          model: MODEL, system: SYSTEM, content: [{ type: 'text', text: promptFor(cfg.name, target, evidence, today) }],
          answerTool: ANSWER_TOOL, maxTurns: LIMITS.maxTurns, maxTokensPerTurn: LIMITS.maxTokensPerTurn, client: client!,
        });
      } catch (err) {
        outcome.push(`| ${target.slug} | Claude call failed${err instanceof Anthropic.APIError ? ` (HTTP ${err.status})` : ''} | | |`);
        continue;
      }
      spent += result.costUsd;
      results.push(result);
      runs.push(...runSummaryLines('feed-watch', target.slug, result), '');
      const finding = result.json as Finding | null;
      if (!finding?.verdict) { outcome.push(`| ${target.slug} | no answer (${result.stopReason}) | | $${result.costUsd.toFixed(4)} |`); continue; }
      const leaked = leakedField(finding);
      if (leaked) { outcome.push(`| ${target.slug} | refused: markup in ${leaked} | | $${result.costUsd.toFixed(4)} |`); process.exitCode = 1; continue; }
      const issue = feedWatchIssue(cfg.name, target, evidence, finding, runUrl);
      if (gateItem && !test) {
        const full = await linear!.getIssue(gateItem.identifier);
        await linear!.addComment(full.id, `**${issue.title}**\n\n${issue.description}`);
        outcome.push(`| ${target.slug} | ${settledVerdict(finding)} | comment on ${gateItem.identifier} | $${result.costUsd.toFixed(4)} |`);
        continue;
      }
      // --test: a hand-made report's item stays out of Ryan's and Instinct's queues (Todo, Lead Claude, titled as a test).
      const created = await linear!.createIssue(test
        ? { teamKey: LINEAR_TEAM, project: LINEAR_PROJECT, title: `[feed-watch test] ${issue.title}`, description: `Test run of CIV-4026, not a real hold: cancel after checking. Would have gone with labels ${issue.labels.join(', ')}, status ${issue.state}.\n\n${issue.description}`, labels: ['Claude'], state: 'Todo' }
        : { teamKey: LINEAR_TEAM, project: LINEAR_PROJECT, title: issue.title, description: issue.description, labels: issue.labels, state: issue.state });
      outcome.push(`| ${target.slug} | ${settledVerdict(finding)} | ${created.identifier} | $${result.costUsd.toFixed(4)} |`);
    }
  } finally {
    recordSpend('feed-watch', results, { runUrl: runUrl ?? null });
  }
  writeSummary([...summary, ...outcome, '', `Run cost: $${spent.toFixed(4)}`, '', ...runs]);
}

if (isEntryPoint(import.meta.url)) main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
