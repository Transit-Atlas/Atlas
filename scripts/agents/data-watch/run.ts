/**
 * CIV-4028: the weekly data watch, as run by .github/workflows/agent-data-watch.yml.
 *
 *   npx tsx scripts/agents/data-watch/run.ts --state <in.json.gz> --out <out.json.gz> [--dry-run] [--limit N]
 *
 * --dry-run judges changes with Claude but files nothing in Linear (it prints the would-be titles'
 * count only). --limit N watches only the first N pages, for a small test.
 * Keys: ANTHROPIC_API_KEY_DATA_WATCH and LINEAR_API_KEY_DATA_WATCH. With no Anthropic key, changed
 * pages are left for next week. It always exits 0 unless the state can't be written.
 */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { runAgent, type RunAgentResult } from '../lib/claude';
import { recordSpend } from '../lib/spend.js';
import { arg } from '../../lib/cliArg';
import { LINEAR_PROJECT, LINEAR_TEAM, LinearClient } from '../lib/linear';
import { writeSummary } from '../lib/summary';
import { readPage } from './pageText';
import { loadState, saveState } from './state';
import { watchTargets } from './targets';
import { parseVerdict, runWatch, summaryLines, type ClassifyResult, type HitTask } from './watch';

/** Haiku: the job is a yes/no reading of a short diff. */
export const MODEL = 'claude-haiku-5-5';
export const MAX_TOKENS_PER_CALL = 400;
/** Lead Instinct; no Chat label (CIV-4028 brief). */
export const LINEAR_LABELS = ['Instinct'];
export const LINEAR_STATE = 'Todo';
/** Agency data requests and replies: new-feed hits go under it. */
export const DATA_REQUESTS_ISSUE = 'CIV-1817';

const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['new_feed', 'terms_change', 'zone_map', 'none'] },
    summary: { type: 'string' },
  },
  required: ['kind', 'summary'],
  additionalProperties: false,
};

async function main() {
  const statePath = resolve(arg('--state') ?? 'data-watch-state.json.gz');
  const outPath = resolve(arg('--out') ?? statePath);
  const dryRun = process.argv.includes('--dry-run');
  const limit = Number(arg('--limit') ?? 0);

  let targets = watchTargets(process.cwd());
  if (limit > 0) targets = targets.slice(0, limit);
  const prior = loadState(statePath);

  const anthropicKey = process.env.ANTHROPIC_API_KEY_DATA_WATCH;
  const linearKey = process.env.LINEAR_API_KEY_DATA_WATCH;
  const client = anthropicKey ? new Anthropic({ apiKey: anthropicKey }) : null;
  const linear = linearKey && !dryRun ? new LinearClient(linearKey) : null;
  let dryRunHits = 0;
  const spent: RunAgentResult[] = [];

  const classify = async (prompt: string): Promise<ClassifyResult> => {
    if (!client) return { verdict: null, costUsd: 0, stopReason: 'no_key' };
    const r = await runAgent({
      client,
      model: MODEL,
      system: 'You read changes to transit agency web pages for Atlas, a transit map. You answer only by calling submit_verdict.',
      content: [{ type: 'text', text: prompt }],
      // CIV-4062: the answer is the tool's input, so text around the call can't mix in.
      answerTool: { name: 'submit_verdict', description: 'Submit which kind of change this is and one plain sentence saying what changed.', schema: VERDICT_SCHEMA },
      maxTurns: 1,
      maxTokensPerTurn: MAX_TOKENS_PER_CALL,
    });
    spent.push(r);
    const verdict = r.json ? parseVerdict(JSON.stringify(r.json)) : null;
    return { verdict, costUsd: r.costUsd, stopReason: r.hitTurnCap ? 'turn_cap' : r.stopReason, usage: r.usage, model: r.servedBy };
  };

  const fileTask = async (task: HitTask): Promise<string> => {
    if (dryRun) { dryRunHits++; return `dry-run-${dryRunHits}`; }
    // No Linear key on a real run: not filed, so the hit stays unaccepted and next week tries again.
    if (!linear) throw new Error('no Linear key');
    // A marker in the description stops a second task for the same change if the state was lost.
    const marker = `data-watch:${createHash('sha256').update(task.key ?? task.title).digest('hex').slice(0, 16)}`;
    const open = await linear.findOpenIssueByText(marker);
    if (open) return open.identifier;
    const issue = await linear.createIssue({
      teamKey: LINEAR_TEAM,
      project: LINEAR_PROJECT,
      title: task.title,
      description: `${task.body}\n\n<!-- ${marker} -->`,
      labels: LINEAR_LABELS,
      state: LINEAR_STATE,
      ...(task.underDataRequests ? { parent: DATA_REQUESTS_ISSUE } : {}),
    });
    return issue.identifier;
  };

  let outcome: Awaited<ReturnType<typeof runWatch>>;
  try {
    outcome = await runWatch(targets, prior, {
      readPage: (url) => readPage(url),
      classify,
      fileTask,
      now: () => new Date().toISOString(),
    });
  } finally {
    recordSpend('data-watch', spent);
  }
  const { state, summary } = outcome;
  saveState(outPath, state);
  writeSummary([
    '### Data watch (CIV-4028)',
    '',
    ...summaryLines(summary).map((l) => `- ${l}`),
    ...(dryRun ? ['- Dry run: nothing filed in Linear.'] : []),
    ...(!client ? ['- No Anthropic key: changed pages left for next week.'] : []),
  ]);
}

main().catch((err) => {
  // Public log: the error's class only, never page text.
  console.error(`data watch failed: ${(err as Error)?.name ?? 'Error'}`);
  process.exit(1);
});
