/** CIV-8183: a test round's saved files read for its tools: the chat, the bank or generator IDs, the marks and the grades. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { RoundMarks, SavedAnswer, SavedCall } from './toolMarks';

export interface Grade { right: boolean | null; overstates: boolean; /** The tool the question was written for, where the grades say. */ planned: string | null }
export interface Round { name: string; prefix: string; date: string; version: string; answers: SavedAnswer[]; marks: RoundMarks | null; grade: (q: string) => Grade | null }
/** A graded answer in a round's or a set's grades file: counted unless it says otherwise. */
interface SavedGrade { id?: string; answer?: string; checked?: boolean; counts?: boolean; harm?: string | null; tool?: string }

const json = <T>(path: string): T | null => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as T : null);
/** One chat's halves share its IDs: "<round>-locked" and "<round>-normal" are both asked from "<round>.ids.json". */
const idsOf = (prefix: string) => json<unknown>(`${prefix}.ids.json`) ?? json<unknown>(`${prefix.replace(/-(locked|normal)$/, '')}.ids.json`);

export function readAnswers(prefix: string): SavedAnswer[] {
  return readFileSync(`${prefix}.jsonl`, 'utf8').split('\n').flatMap(line => {
    if (!line.trim()) return [];
    const a = JSON.parse(line) as Omit<SavedAnswer, 'tools'> & { tools?: unknown };
    if (typeof a.q !== 'number' || typeof a.question !== 'string') return [];
    // The earliest rounds list only the tools' names.
    const tools = (Array.isArray(a.tools) ? a.tools as Array<string | SavedCall> : []).flatMap(t => (typeof t === 'string' ? [{ name: t }] : t?.name ? [t] : []));
    return [{ q: a.q, question: a.question, tools }];
  });
}

/** Every grade in the folder's grades files, by the question's ID. Where two files grade one ID, the later file wins. */
export function readGrades(dir: string): Map<string, Grade> {
  const out = new Map<string, Grade>();
  for (const f of readdirSync(dir).filter(f => /grades.*\.json$/.test(f)).sort()) {
    const list = json<unknown>(join(dir, f));
    for (const g of Array.isArray(list) ? list as SavedGrade[] : []) {
      if (!g.id) continue;
      const counts = g.checked !== false && g.counts !== false && (g.answer === 'pass' || g.answer === 'fail');
      out.set(g.id, { right: counts ? g.answer === 'pass' : null, overstates: g.harm === 'overstates', planned: g.tool ?? null });
    }
  }
  return out;
}

export function readRound(prefix: string, grades: Map<string, Grade>): Round {
  const name = basename(prefix), ids = idsOf(prefix), scores = json<Record<string, string | null>>(`${prefix}.scores.json`);
  const version = json<{ serverVersion?: string }>(`${prefix}.meta.json`)?.serverVersion;
  return {
    name, prefix, date: name.slice(0, 10), version: version ?? 'not recorded', answers: readAnswers(prefix), marks: json<RoundMarks>(`${prefix}.tools.json`),
    grade: q => {
      const id = Array.isArray(ids) ? ids[Number(q) - 1] as unknown : null, graded = typeof id === 'string' ? grades.get(id) : undefined;
      if (graded) return graded;
      const score = scores?.[q];
      return score === 'pass' || score === 'fail' ? { right: score === 'pass', overstates: false, planned: null } : null;
    },
  };
}
