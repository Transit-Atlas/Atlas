#!/usr/bin/env tsx
/**
 * CIV-7602: says something once in the private issues repo when nothing failed. It opens one issue with the title given, or adds a
 * comment while that issue is still open; whoever reads it closes it. Its hidden line keeps it out of the bug-cause check (oneIssue.ts, ALARM_MARKER). A failure goes through tell-quiet-failures.ts instead.
 *
 *   NOTES_FILE=<file, one note a line> RUN_URL=<url> npx tsx scripts/ops/tell-private-note.ts "<issue title>"
 *
 * --each (CIV-8098): every line is an issue of its own, titled "<issue title>: <the line up to its first colon>", which ends in a date. It is opened
 * once: never again for the same title, even after someone closed it.
 *
 * The notes are never printed: the run log is public. Env: NOTES_FILE, ISSUES_TOKEN, RUN_URL.
 */
import { existsSync, readFileSync } from 'node:fs';
import { githubRepoFetch } from '../agents/lib/github.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { findOpenIssueByTitle, issueTitleUsed, type OpenIssue } from './oneIssue.ts';

export const noteLines = (text: string): string[] => [...new Set(text.split('\n').map(l => l.trim()).filter(Boolean))];

export function noteBody(notes: readonly string[], runUrl: string): string {
  return [...notes.map(n => `- ${n}`), '', `Nothing failed. Run: ${runUrl}`, '', 'Close this once it has been read.', '<!-- private-note: -->'].join('\n');
}

interface Github { find: (title: string) => Promise<OpenIssue | null>; send: (path: string, body: object) => Promise<unknown> }
const github: Github = { find: findOpenIssueByTitle, send: (path, body) => githubRepoFetch(path, { method: 'POST', body: JSON.stringify(body) }) };

export async function postNote(title: string, notes: readonly string[], runUrl: string, { find, send }: Github = github): Promise<void> {
  const body = noteBody(notes, runUrl), open = await find(title);
  await (open ? send(`/issues/${open.number}/comments`, { body }) : send('/issues', { title, body }));
}

/** Opens one issue a note, unless one with its title was opened before. Returns how many it opened. */
export async function postEach(title: string, notes: readonly string[], runUrl: string, used: (title: string, since: string) => Promise<boolean> = issueTitleUsed, send: Github['send'] = github.send): Promise<number> {
  let opened = 0;
  for (const note of notes) {
    const name = note.split(':')[0], since = /\d{4}-\d{2}-\d{2}$/.exec(name)?.[0];
    if (!since) throw new Error('A note for --each starts with "<what> <YYYY-MM-DD>:"');
    if (await used(`${title}: ${name}`, since)) continue;
    await send('/issues', { title: `${title}: ${name}`, body: [note, '', `Run: ${runUrl}`, '', 'Nothing closes this by itself. Close it once the day is settled.', '<!-- private-note: -->'].join('\n') });
    opened++;
  }
  return opened;
}

async function main(): Promise<void> {
  const title = process.argv[2];
  if (!title) throw new Error('Usage: tell-private-note.ts "<issue title>"');
  const file = process.env.NOTES_FILE;
  const notes = file && existsSync(file) ? noteLines(readFileSync(file, 'utf8')) : [];
  const runUrl = process.env.RUN_URL ?? 'not given';
  if (process.argv.includes('--each')) { console.log(`Notes posted: ${await postEach(title, notes, runUrl)} of ${notes.length}.`); return; }
  if (notes.length) await postNote(title, notes, runUrl);
  console.log(notes.length ? `Notes posted: ${notes.length}.` : 'Nothing to note.');
}

if (ranDirectly(import.meta.url)) await main();
