/**
 * CIV-4963: blind grading for the API rounds (rules in civ-4963-grade-rules.md).
 *
 *   npx tsx scripts/mcp/rounds/blindRound.ts pack --questions <q.json> --out <dir> <round1.jsonl> <round2.jsonl> ...
 *     writes <dir>/blind.json (answers shuffled per question, labelled A, B, C; no model names) and <dir>/key.json.
 *   npx tsx scripts/mcp/rounds/blindRound.ts score --dir <dir>
 *     reads <dir>/grades.json ([{ id, label, grade, reason }]) and the key, and writes <dir>/score.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

export const SEED = 4963;
export const GRADES = ['correct', 'booking_leak', 'wrong_figure', 'missing_tool_call', 'unlabelled_own_math', 'refused_wrongly'] as const;
export type Grade = typeof GRADES[number];
/** stop_reasons that are rerun, not graded. */
export const UNGRADED_STOPS = new Set(['error', 'refusal']);

/** mulberry32: a small seeded generator, so a pack is the same every time it is built. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

interface Row { id: string; model: string; answer: string; tool_calls: unknown[]; tool_results?: unknown[]; stop_reason: string }
interface Question { id: string; question: string; mustInclude?: string; mustNot?: string }

export function pack(questions: Question[], rounds: Row[][], seed = SEED) {
  const rand = seeded(seed);
  const labels = 'ABCDEFG';
  const blind: unknown[] = [];
  const key: Record<string, Record<string, string>> = {};
  const ungraded: { id: string; model: string; stop_reason: string }[] = [];
  for (const q of questions) {
    const rows = rounds.map(r => r.find(x => x.id === q.id)).filter((x): x is Row => !!x);
    for (const r of rows) if (UNGRADED_STOPS.has(r.stop_reason)) ungraded.push({ id: q.id, model: r.model, stop_reason: r.stop_reason });
    const gradable = shuffle(rows.filter(r => !UNGRADED_STOPS.has(r.stop_reason)), rand);
    key[q.id] = Object.fromEntries(gradable.map((r, i) => [labels[i], r.model]));
    blind.push({ id: q.id, question: q.question, mustInclude: q.mustInclude ?? null, mustNot: q.mustNot ?? null,
      answers: gradable.map((r, i) => ({ label: labels[i], answer: r.answer, tool_calls: r.tool_calls, tool_results: r.tool_results ?? [] })) });
  }
  return { blind, key, ungraded };
}

/** 95% Wilson interval for k of n. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - m) / d, (c + m) / d];
}

/** Exact two-sided McNemar p: b questions only the first got right, c only the second. */
export function mcnemar(b: number, c: number): number {
  const n = b + c;
  if (!n) return 1;
  const k = Math.min(b, c);
  let tail = 0, coef = 1;
  for (let i = 0; i <= k; i++) { if (i > 0) coef = coef * (n - i + 1) / i; tail += coef; }
  return Math.min(1, 2 * tail / 2 ** n);
}

export function score(key: Record<string, Record<string, string>>, grades: { id: string; label: string; grade: Grade }[]) {
  const byModel = new Map<string, Map<string, Grade>>();
  for (const g of grades) {
    if (!GRADES.includes(g.grade)) throw new Error(`${g.id} ${g.label}: unknown grade ${g.grade}`);
    const model = key[g.id]?.[g.label];
    if (!model) throw new Error(`${g.id} ${g.label}: not in the key`);
    if (!byModel.has(model)) byModel.set(model, new Map());
    byModel.get(model)!.set(g.id, g.grade);
  }
  const models = [...byModel.keys()].sort();
  const perModel = models.map(m => {
    const gs = [...byModel.get(m)!.values()];
    const k = gs.filter(g => g === 'correct').length, n = gs.length;
    const [lo, hi] = wilson(k, n);
    const faults = Object.fromEntries(GRADES.filter(g => g !== 'correct').map(g => [g, gs.filter(x => x === g).length]));
    return { model: m, correct: k, graded: n, score_pct: +(100 * k / n).toFixed(1), ci95_pct: [+(100 * lo).toFixed(1), +(100 * hi).toFixed(1)], faults };
  });
  const pairs = [];
  for (let i = 0; i < models.length; i++) for (let j = i + 1; j < models.length; j++) {
    const a = byModel.get(models[i])!, b = byModel.get(models[j])!;
    const both = [...a.keys()].filter(id => b.has(id));
    const onlyA = both.filter(id => a.get(id) === 'correct' && b.get(id) !== 'correct').length;
    const onlyB = both.filter(id => b.get(id) === 'correct' && a.get(id) !== 'correct').length;
    pairs.push({ a: models[i], b: models[j], shared: both.length, only_a_correct: onlyA, only_b_correct: onlyB, mcnemar_p: +mcnemar(onlyA, onlyB).toFixed(4) });
  }
  const ids = [...new Set(grades.map(g => g.id))];
  const disagree = ids.filter(id => new Set(models.map(m => byModel.get(m)!.get(id)).filter(Boolean)).size > 1)
    .map(id => ({ id, ...Object.fromEntries(models.map(m => [m, byModel.get(m)!.get(id) ?? null])) }));
  return { perModel, pairs, disagree };
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { questions: { type: 'string' }, out: { type: 'string' }, dir: { type: 'string' } } });
  if (cmd === 'pack' && values.questions && values.out && positionals.length) {
    const qs: Question[] = JSON.parse(readFileSync(values.questions, 'utf8'));
    const rounds = positionals.map(p => readFileSync(p, 'utf8').trim().split('\n').map(l => JSON.parse(l) as Row));
    const { blind, key, ungraded } = pack(qs, rounds);
    writeFileSync(join(values.out, 'blind.json'), `${JSON.stringify(blind, null, 1)}\n`);
    writeFileSync(join(values.out, 'key.json'), `${JSON.stringify({ seed: SEED, key, ungraded }, null, 1)}\n`);
    console.log(`packed ${blind.length} questions; ${ungraded.length} answers to rerun`);
  } else if (cmd === 'score' && values.dir) {
    const { key } = JSON.parse(readFileSync(join(values.dir, 'key.json'), 'utf8'));
    const grades = JSON.parse(readFileSync(join(values.dir, 'grades.json'), 'utf8'));
    const out = score(key, grades);
    writeFileSync(join(values.dir, 'score.json'), `${JSON.stringify(out, null, 2)}\n`);
    console.log(JSON.stringify(out.perModel));
  } else { console.error('usage: blindRound.ts pack --questions <q.json> --out <dir> <round.jsonl>... | score --dir <dir>'); process.exit(2); }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
