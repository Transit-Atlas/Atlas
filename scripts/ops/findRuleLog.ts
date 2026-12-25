/**
 * CIV-7185 part 3: one line per find-rule run (the chat, the words searched, how many results came back), in one file on
 * this Mac, outside every repo: ~/.cache/atlas-find-rule/usage.jsonl. It shows whether chats search before they file.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const usageLogFile = (home = homedir()): string => join(home, '.cache', 'atlas-find-rule', 'usage.jsonl');

export interface Run { mode: 'search' | 'filing' | 'cause'; words: string; results: number; failed: boolean }

/** Words that look like a key or token, so one pasted into a search never reaches the file. */
const SECRET = /\b(?:lin_(?:api|oauth)_|gh[a-z]_|github_pat_|sk-|sntry[a-z]*_|Bearer\s+)\S+|[A-Za-z0-9_+/=-]{32,}/gi;
const withoutSecrets = (words: string): string => words.replace(SECRET, '[left out]');

/** The chat is the worktree's folder, since each chat keeps one; the session tells two chats in one folder apart. */
export function logRun(run: Run, { repo, home, now = new Date(), session = process.env.CLAUDE_CODE_SESSION_ID }: { repo: string; home?: string; now?: Date; session?: string }): void {
  const file = usageLogFile(home);
  const line = { at: now.toISOString(), chat: basename(repo), session: session?.slice(0, 8) ?? null, ...run, words: withoutSecrets(run.words) };
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch (e) {
    console.error(`find-rule: this run wasn't recorded in ${file} (${e instanceof Error ? e.message : String(e)}).`);
  }
}
