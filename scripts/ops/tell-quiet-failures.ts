#!/usr/bin/env tsx
/**
 * CIV-6236: says when a step that is allowed to fail did fail. Such a step (continue-on-error) leaves its run green, so a
 * broken one could go unseen for weeks. A workflow runs this near its end with each such step's outcome; it keeps one open
 * issue per workflow in the private issues repo (oneIssue.ts): opened when a step fails, updated when which steps fail
 * changes, closed when they all pass. The step that runs this must not itself be allowed to fail: then nobody would know.
 *
 *   STEPS="failure Name of a step
 *   success Name of another" npx tsx scripts/ops/tell-quiet-failures.ts "<what the workflow is called in the issue's title>"
 *
 * Env: STEPS (one "<outcome> <step name>" a line, from steps.<id>.outcome), ISSUES_TOKEN, RUN_URL, and optionally REASONS_FILE:
 * one reason a line, listed in the private issue under the failed steps and never printed here, where the log is public (CIV-7602).
 */
import { existsSync, readFileSync } from 'node:fs';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

export interface StepOutcome { name: string; outcome: string }

const OUTCOMES = new Set(['success', 'failure', 'cancelled', 'skipped']);

/** Reads STEPS. An empty or unknown outcome means a wrong step id in the workflow, so it stops rather than reading as fine. */
export function parseSteps(text: string): StepOutcome[] {
  const steps = text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const [outcome, ...name] = l.split(' ');
    if (!OUTCOMES.has(outcome) || !name.length) throw new Error(`Not "<outcome> <step name>": "${l}". Check the step's id in the workflow.`);
    return { outcome, name: name.join(' ') };
  });
  if (!steps.length) throw new Error('STEPS names no step.');
  return steps;
}

export function failedMarker(failed: readonly string[]): string {
  return `<!-- failed-steps: ${[...failed].sort().join(' | ')} -->`;
}

export function failedInBody(body: string | null): string[] {
  return (/<!-- failed-steps: (.*?) -->/.exec(body ?? '')?.[1] ?? '').split(' | ').filter(Boolean);
}

/**
 * The steps failing now. A timed-out step reads as cancelled, so that counts. A skipped one says nothing new: it stays
 * listed if the open issue names it, so a step that didn't get to run never closes the issue.
 */
export function failingNow(steps: readonly StepOutcome[], before: readonly string[]): string[] {
  return steps.filter(s => s.outcome === 'failure' || s.outcome === 'cancelled' || (s.outcome === 'skipped' && before.includes(s.name))).map(s => s.name);
}

/** What the private issue lists: the failed steps, then their reasons. The hidden line splits on " | ", so a reason can't hold one, nor a ">": every way of ending the comment (-->, --!>) needs it. */
export function withReasons(failed: readonly string[], reasons: string): string[] {
  if (!failed.length) return [];
  return [...failed, ...new Set(reasons.split('\n').map(l => l.replace(/[|>]|--+!?/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean))];
}

export function quietFailuresBody(workflow: string, failed: readonly string[], runUrl: string): string {
  return [
    `Part of "${workflow}" failed. The run itself can still look green, because these steps must not stop the rest of it.`,
    '',
    'Failing now:',
    ...failed.map(f => `- ${f}`),
    '',
    `Run: ${runUrl}`,
    '',
    'This issue updates when the list changes and closes itself when every step passes.',
    failedMarker(failed),
  ].join('\n');
}

async function main(): Promise<void> {
  const workflow = process.argv[2];
  if (!workflow) throw new Error('Usage: tell-quiet-failures.ts "<workflow>"');
  const steps = parseSteps(process.env.STEPS ?? '');
  const runUrl = process.env.RUN_URL ?? 'not given';
  const title = `Failed quietly: ${workflow}`;
  const open = await findOpenIssueByTitle(title);
  const before = open ? failedInBody(open.body) : null;
  const failed = failingNow(steps, before ?? []);
  console.log(failed.length ? `Failed: ${failed.join('; ')}` : 'None of these steps failed.');
  const reasonsFile = process.env.REASONS_FILE;
  const listed = withReasons(failed, reasonsFile && existsSync(reasonsFile) ? readFileSync(reasonsFile, 'utf8') : '');
  await applyIssueAction(oneIssueAction(listed, before), {
    title, open, body: quietFailuresBody(workflow, listed, runUrl),
    updateNote: `Failing now: ${listed.join('; ')}. Run: ${runUrl}`,
    closeNote: `Every step passed: ${runUrl}`,
  });
}

if (ranDirectly(import.meta.url)) await main();
