/**
 * CIV-3199 (Ryan, 2026-12-06, picked building it now as "a changing bank of about 300 questions"; "I think the questions
 * should change as we improve the MCP no? Like each round might have different questions"): reads the question bank,
 * QUESTIONS.md, the one list. A question is active until its row is moved to the "Retired questions" section with the
 * date and why; retired rows are kept, so their past grades still count.
 */
import { readFileSync } from 'node:fs';
import { QUESTIONS_FILE } from '../scripts/lib/atlasInternal.js';

/** CIV-4572: the bank lives in Atlas-Internal (mcp/QUESTIONS.md). */
export const QUESTIONS_PATH = QUESTIONS_FILE();
export const RETIRED_HEADING = 'Retired questions';
/** The bank's ID form: a group's letters, then its number (F7, LV12). */
export const QUESTION_ID = /^[A-Z]+\d+$/;

export interface BankQuestion {
  id: string;
  /** The section it sits in (for a retired one, the section it was retired from is not kept: its ID's letters say it). */
  group: string;
  question: string;
  audience: string;
  mustInclude: string;
  retired: { date: string; why: string } | null;
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

export function parseBank(md: string): BankQuestion[] {
  const out: BankQuestion[] = [];
  let group = '';
  for (const line of md.split('\n')) {
    const h = line.match(/^## (.+)$/);
    if (h) { group = h[1].trim(); continue; }
    if (!line.startsWith('|')) continue;
    const [id, question, audience, mustInclude, date, why] = cells(line);
    if (!QUESTION_ID.test(id ?? '')) continue;
    const retired = group === RETIRED_HEADING ? { date: date ?? '', why: why ?? '' } : null;
    out.push({ id, group, question: question ?? '', audience: audience ?? '', mustInclude: mustInclude ?? '', retired });
  }
  return out;
}

export const readBank = (path = QUESTIONS_PATH) => parseBank(readFileSync(path, 'utf8'));
export const activeQuestions = (bank: BankQuestion[]) => bank.filter(q => !q.retired);
