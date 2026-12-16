/**
 * CIV-4221 (Ryan, 2026-12-05: "In the MCP http://localhost:5182/internal/mcp page we could list how many questoins we
 * have tested w each and the pass/fail rate if we rlly wanted", picked 1): counts the questions each AI app has been
 * asked in the saved test rounds (_reports/mcp-tests, git-excluded, in the main checkout), and passes and fails only
 * where a round recorded them. A result is never worked out from an answer.
 *
 * Where a pass or fail is read from:
 * - `<round>.scores.json` beside a round's chat (`{ "1": "pass", "2": "fail", "3": null }`, null = not scored yet),
 *   written by the runners and filled in with `score-round.ts`;
 * - before scores files existed, a dated TEST-LOG.md section's "N of M passed" line (only the 2026-11-28 round has one).
 *   A "figure check" line is the figure script's own check, not an app's answers, so it is not read.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { API_ROUND_CLIENT, automatedTallyApp, MCP_APP_NAMING_BAR, TALLY_HARNESS_APPS, type McpTestTally, type TallyApp, type TallyDay, type TallyModelRow, type TallyQuestionRow, type TallyRow, type TallyVersionRow } from '../shared/mcpTestTally.js';
import { readBank, type BankQuestion } from './questionBank.js';

/** TEST-LOG tallies are read only for sections dated before scores files began, so a round is never counted twice. */
export const SCORES_FILES_FROM = '2026-12-06';

type Verdict = 'pass' | 'fail' | null;
/**
 * CIV-3199: a round drawn from the bank keeps its question IDs in order in `<round>.ids.json` (["F7", "C14", ...]), so
 * scores "1", "2", ... are bank questions; the Atlas Studio version comes from the round's meta file (serverVersion).
 */
interface Chat { date: string; /** The round it belongs to (roundOf). */ round: string; app: TallyApp; questions: number; verdicts: Verdict[]; graded: { id: string; version: string; verdict: 'pass' | 'fail' }[]; /** Bank IDs asked, graded or not. */ asked: string[]; version: string | null; /** CIV-5230: the model the round recorded (modelOf), null when it recorded none. */ model: string | null; /** CIV-5230: the cost the round logged, null when it logged none. */ costUsd: number | null; /** CIV-5500: each bank question asked, with its verdict and what the chat's own line records (null when it records none). */ askings: Asking[] }
/** CIV-5500: one asking of a bank question in a round. */
interface Asking { id: string; verdict: Verdict; calls: number | null; costUsd: number | null }

const readJson = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'));
const jsonLines = (p: string): Record<string, unknown>[] => readFileSync(p, 'utf8').split('\n').flatMap(l => {
  if (!l.trim()) return [];
  try { const v = JSON.parse(l); return v && typeof v === 'object' && !Array.isArray(v) ? [v as Record<string, unknown>] : []; } catch { return []; }
});

/** The app a chat was asked in: the meta file's client, else the runner's own words in the file name, else its log format. */
function appOf(name: string, meta: { client?: string } | null, lines: Record<string, unknown>[]): TallyApp | null {
  const client = meta?.client ?? '';
  if (client === API_ROUND_CLIENT) return 'Claude API';
  // CIV-5106: a round asked in the Claude app (claude.ai on the web or desktop) counts as Claude, not Claude Code.
  if (client.startsWith('claude.ai')) return 'Claude';
  if (client.startsWith('claude-code')) return 'Claude Code';
  if (client.startsWith('agy') || /gemini/i.test(name)) return 'Gemini';
  if (client.startsWith('codex') || /codex/i.test(name)) return 'Codex';
  // CIV-5679: Cursor CLI rounds (cursor-agent; the CIV-5562 round's meta says "cursor-agent auto").
  if (client.startsWith('cursor') || /cursor/i.test(name)) return 'Cursor';
  if (/claude/i.test(name)) return 'Claude Code';
  // Claude Code's own logs: its stream-json (a "result" per question) or a saved chat (sessionId on every line).
  if (lines.some(l => l.type === 'result' || typeof l.sessionId === 'string')) return 'Claude Code';
  return null;
}

/** Questions asked in one chat log, or null when the log asks none (tool calls made by hand, server traces). */
function questionsIn(lines: Record<string, unknown>[], summaryLength: number | null): number | null {
  if (summaryLength !== null) return summaryLength;
  const results = lines.filter(l => l.type === 'result').length;
  if (results) return results;
  // run-round.py (and the older run-agy.py and run-codex.py): one line per question, numbered in q.
  const asked = lines.filter(l => typeof l.question === 'string' && typeof l.q === 'number').length;
  if (asked) return asked;
  const typed = lines.filter(l => {
    if (l.type !== 'user' || l.isMeta) return false;
    const content = (l.message as { content?: unknown } | undefined)?.content;
    return typeof content === 'string' || (Array.isArray(content) && content.some(c => (c as { type?: string }).type === 'text'));
  }).length;
  return typed || null;
}

function scoresOf(path: string): Verdict[] {
  if (!existsSync(path)) return [];
  const s = readJson(path) as Record<string, unknown>;
  return Object.values(s).map(v => (v === 'pass' || v === 'fail' ? v : null));
}

/** What a round's meta file records (runners: mcp/run-round.py, the API round runner). */
interface RoundMeta { client?: string; serverVersion?: unknown; model?: unknown; costUsd?: unknown }

/**
 * CIV-5230: one name per model. Rounds record the same model several ways ("sonnet" in a client string, "sonnet-5.5" in
 * claude.ai's, "claude-sonnet-5-5" in an API round's meta), so each model's full name is listed here with the other ways a
 * round writes it, compared ignoring case and punctuation. A name in no list shows as written, never guessed into one.
 */
export const MODEL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'claude-opus-5-5': ['opus', 'opus-5.5', 'opus-5-5'],
  'claude-sonnet-5-5': ['sonnet', 'sonnet-5.5', 'sonnet-5-5'],
  'claude-haiku-5-5': ['haiku', 'haiku-5.5', 'haiku-5-5'],
  'Gemini 4 Hydrogen (High)': ['gemini-4-hydrogen-high'],
};
const modelKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const MODEL_BY_KEY = new Map(Object.entries(MODEL_ALIASES).flatMap(([full, aliases]) => [full, ...aliases].map(a => [modelKey(a), full] as const)));
export const canonicalModel = (name: string): string => MODEL_BY_KEY.get(modelKey(name)) ?? name;

/**
 * CIV-5230: the model a round was asked with: meta.model, else a name the client string states plainly ("claude-code sonnet
 * locked", "claude.ai free sonnet-5.5 medium ...", "agy gemini-3.8-flash-high"), then named by canonicalModel. A client that
 * names none ("codex", "claude-code locked", "agy default") gives null, never a guess.
 */
export function modelOf(meta: RoundMeta | null): string | null {
  if (typeof meta?.model === 'string' && meta.model.trim()) return canonicalModel(meta.model.trim());
  const client = (meta?.client ?? '').trim();
  const claude = client.match(/^claude(?:-code|\.ai)\b.*?\b((?:opus|sonnet|haiku)(?:-[\w.]+)?)/i);
  if (claude) return canonicalModel(claude[1]);
  const agy = client.match(/^agy\s+(.+)$/i)?.[1].trim();
  return agy && agy.toLowerCase() !== 'default' ? canonicalModel(agy) : null;
}
const costOf = (meta: RoundMeta | null) => (typeof meta?.costUsd === 'number' && Number.isFinite(meta.costUsd) ? meta.costUsd : null);

const versionOf = (meta: RoundMeta | null) => (typeof meta?.serverVersion === 'string' && meta.serverVersion ? meta.serverVersion : null);

/**
 * CIV-3199: the bank IDs a round asked, in order, from `<round>.ids.json` (none for rounds from before the bank). A
 * question not in the bank is null there, so the rest keep their places beside the scores.
 */
function idsOf(prefix: string): (string | null)[] {
  if (!existsSync(`${prefix}.ids.json`)) return [];
  const ids = readJson(`${prefix}.ids.json`);
  return Array.isArray(ids) ? ids.map(id => (typeof id === 'string' ? id : null)) : [];
}
export const askedOf = (prefix: string): string[] => idsOf(prefix).filter((id): id is string => id !== null);

/** CIV-3199: each graded answer of a bank round, as (bank ID, Atlas Studio version, pass or fail). */
export function gradedOf(prefix: string, verdicts: Verdict[], meta: RoundMeta | null): Chat['graded'] {
  const version = versionOf(meta);
  if (!version) return [];
  return idsOf(prefix).flatMap((id, i) => {
    const verdict = verdicts[i];
    return id && verdict ? [{ id, version, verdict }] : [];
  });
}

/**
 * CIV-5500: each bank question a round asked (ids.json order, matching the scores), with the tool calls its chat line lists
 * (a `tools` array, written by the by-hand runners) and a per-question `costUsd` if a line has one. Rounds whose lines hold
 * neither (Claude Code's stream, the API rounds, which log one cost per round) give null, never a share worked out.
 */
export function askingsOf(prefix: string, verdicts: Verdict[], lines: Record<string, unknown>[]): Asking[] {
  return idsOf(prefix).flatMap((id, i) => {
    if (!id) return [];
    const line = lines.find(l => l.q === i + 1 && typeof l.question === 'string');
    const cost = line?.costUsd;
    return [{ id, verdict: verdicts[i] ?? null, calls: Array.isArray(line?.tools) ? (line!.tools as unknown[]).length : null, costUsd: typeof cost === 'number' && Number.isFinite(cost) ? cost : null }];
  });
}

const DATE = /^(\d{4}-\d{2}-\d{2})/;

export function readChats(dir: string): { chats: Chat[]; notCounted: McpTestTally['notCounted'] } {
  const chats: Chat[] = [];
  const notCounted: McpTestTally['notCounted'] = [];
  for (const name of readdirSync(dir).sort()) {
    const date = name.match(DATE)?.[1];
    if (!date) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      // A round kept as one chat per question (2026-11-28): every <id>.jsonl is one chat. A void run is left out.
      if (/-void$/.test(name)) { notCounted.push({ file: name, why: 'void run' }); continue; }
      const files = readdirSync(path).filter(f => f.endsWith('.jsonl'));
      const meta = existsSync(`${path}.meta.json`) ? readJson(`${path}.meta.json`) as RoundMeta : null;
      const lines = files.flatMap(f => jsonLines(join(path, f)));
      const app = appOf(name, meta, lines);
      const questions = files.map(f => questionsIn(jsonLines(join(path, f)), null) ?? 0).reduce((a, b) => a + b, 0);
      if (!app || !questions) { notCounted.push({ file: name, why: app ? 'no questions' : 'app not recorded' }); continue; }
      const verdicts = scoresOf(`${path}.scores.json`);
      chats.push({ date, round: roundOf(name), app, questions, verdicts, graded: gradedOf(path, verdicts, meta), asked: askedOf(path), version: versionOf(meta), model: modelOf(meta), costUsd: costOf(meta), askings: askingsOf(path, verdicts, lines) });
      continue;
    }
    if (!name.endsWith('.jsonl')) continue;
    const prefix = path.slice(0, -'.jsonl'.length);
    const lines = jsonLines(path);
    const meta = existsSync(`${prefix}.meta.json`) ? readJson(`${prefix}.meta.json`) as RoundMeta : null;
    const summary = existsSync(`${prefix}-summary.json`) ? readJson(`${prefix}-summary.json`) : null;
    const questions = questionsIn(lines, Array.isArray(summary) ? summary.length : null);
    if (!questions) { notCounted.push({ file: name, why: 'no questions (tool calls only)' }); continue; }
    const app = appOf(name, meta, lines);
    if (!app) { notCounted.push({ file: name, why: 'app not recorded' }); continue; }
    const verdicts = scoresOf(`${prefix}.scores.json`);
    chats.push({ date, round: roundOf(name), app, questions, verdicts, graded: gradedOf(prefix, verdicts, meta), asked: askedOf(prefix), version: versionOf(meta), model: modelOf(meta), costUsd: costOf(meta), askings: askingsOf(prefix, verdicts, lines) });
  }
  return { chats, notCounted };
}

// CIV-4922: "Claude on the web" is the Claude app (web or desktop); any other "Claude" in a heading is Claude Code.
const LOG_APPS: [RegExp, TallyApp][] = [[/\bGemini\b/, 'Gemini'], [/\bCodex\b/, 'Codex'], [/\bCursor\b/, 'Cursor'], [/\bClaude on the web\b/, 'Claude'], [/\bClaude\b(?! on the web)/, 'Claude Code']];
const logAppOf = (heading: string): TallyApp | null => {
  const hits = LOG_APPS.filter(([re]) => re.test(heading));
  return hits.length === 1 ? hits[0][1] : null;
};

/**
 * CIV-4922: a round a person ran by hand in an app with no saved chats (Ryan's own test in Claude on the web, 2026-12-09),
 * recorded in TEST-LOG.md as "N questions asked, not graded" under a heading that names the app. It counts as a round and
 * its questions, never toward the naming bar (no graded pairs).
 */
export function readLogUngraded(log: string): { date: string; app: TallyApp; round: string; questions: number }[] {
  const out: { date: string; app: TallyApp; round: string; questions: number }[] = [];
  let date: string | null = null;
  let app: TallyApp | null = null;
  let round = '';
  for (const line of log.split('\n')) {
    const h = line.match(/^## (\d{4}-\d{2}-\d{2}):(.*)$/);
    if (h) { date = h[1]; app = logAppOf(h[2]); round = line; continue; }
    const m = line.match(/^(\d+) questions? asked, not graded\b/i);
    if (date && app && m) out.push({ date, app, round, questions: Number(m[1]) });
  }
  return out;
}

/** "N of M passed" lines in TEST-LOG sections dated before SCORES_FILES_FROM, with the app the heading names. */
export function readLogTallies(log: string): { date: string; app: TallyApp; passed: number; failed: number }[] {
  const out: { date: string; app: TallyApp; passed: number; failed: number }[] = [];
  let date: string | null = null;
  let app: TallyApp | null = null;
  for (const line of log.split('\n')) {
    const h = line.match(/^## (\d{4}-\d{2}-\d{2}):(.*)$/);
    if (h) { date = h[1]; app = logAppOf(h[2]); continue; }
    if (!date || !app || date >= SCORES_FILES_FROM || /figure check/i.test(line)) continue;
    const m = line.match(/(\d+) of (\d+) passed/i);
    if (m) out.push({ date, app, passed: Number(m[1]), failed: Number(m[2]) - Number(m[1]) });
  }
  return out;
}

/** CIV-3199: distinct (bank question, version) pairs graded and right, and whether the app has met the naming bar. */
export function barOf(m: Map<string, 'pass' | 'fail'> | undefined): Pick<TallyRow, 'bankGraded' | 'bankRight' | 'meetsBar'> {
  const bankGraded = m?.size ?? 0;
  const bankRight = m ? [...m.values()].filter(v => v === 'pass').length : 0;
  const meetsBar = bankGraded >= MCP_APP_NAMING_BAR.questions && bankRight >= bankGraded * MCP_APP_NAMING_BAR.rightShare;
  return { bankGraded, bankRight, meetsBar };
}

/**
 * CIV-4494 (Ryan: "should we list the numbr of rounds we have done for each too"; the manager: "Ryan reads the number as
 * the truth"): the round a saved chat belongs to. A round's chats share its dated name and differ only by a chat number,
 * (chain-M3), the locked or normal run, a core or extra half, a rerun of its fails, a repeat run (branch-T6-run2), and the app: 2026-11-21-breaker-r4-locked-12 and 2026-11-21-breaker-r4-normal are both
 * round 2026-11-21-breaker-r4. Counted from the saved chats, which name the app for every round; TEST-LOG.md doesn't
 * (15 of its 32 dated sections name none), so the first count from it read short.
 */
export function roundOf(name: string): string {
  return name.replace(/\.jsonl$/, '').replace(/-run\d+$/, '').replace(/-M?\d+$/, '').replace(/-rerun$/, '')
    .replace(/-(locked|normal|core|extra)$/, '').replace(/-(branch|hosted)-T\d+$/, '').replace(/-(claude|gemini|codex|agy)$/, '')
    .replace(/-(opus|sonnet|haiku)$/, ''); // CIV-5226: an API round's one file per model
}

export function buildTally(dir: string, log: string, bank: BankQuestion[] = readBank()): McpTestTally {
  const { chats, notCounted } = readChats(dir);
  const ungraded = readLogUngraded(log), logTallies = readLogTallies(log);
  // CIV-5502: the Automation rounds (Claude API) on their own too, for the Analytics page's Include menu with Automation
  // picked and Internal not. Every round is Internal, so Internal shows them all.
  const auto = (x: { app: TallyApp }) => automatedTallyApp(x.app);
  return { ...tallyOf(chats, notCounted, ungraded, logTallies, bank), automation: tallyOf(chats.filter(auto), [], ungraded.filter(auto), logTallies.filter(auto), bank) };
}

function tallyOf(chats: Chat[], notCounted: McpTestTally['notCounted'], ungraded: ReturnType<typeof readLogUngraded>, logTalliesAll: ReturnType<typeof readLogTallies>, bank: BankQuestion[]): McpTestTally {
  const days = new Map<string, TallyDay>();
  const day = (date: string, app: TallyApp) => {
    const key = `${date}|${app}`;
    if (!days.has(key)) days.set(key, { date, app, questions: 0, scored: 0, passed: 0, failed: 0 });
    return days.get(key)!;
  };
  for (const c of chats) {
    const d = day(c.date, c.app);
    d.questions += c.questions;
    d.passed += c.verdicts.filter(v => v === 'pass').length;
    d.failed += c.verdicts.filter(v => v === 'fail').length;
  }
  for (const u of ungraded) day(u.date, u.app).questions += u.questions;
  for (const t of logTalliesAll) {
    const d = days.get(`${t.date}|${t.app}`);
    if (!d) continue; // a tally with no saved chats behind it is not counted
    d.passed += t.passed;
    d.failed += t.failed;
  }
  for (const d of days.values()) d.scored = d.passed + d.failed;
  // A hand count with no saved chats behind it is not counted (above), here or in the model rows.
  const logCounted = logTalliesAll.filter(t => days.has(`${t.date}|${t.app}`));
  const dayList = [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.app.localeCompare(b.app));
  // CIV-3199: each bank question counts once per Atlas Studio version; a later grade of the same pair replaces the earlier.
  const pairs = new Map<TallyApp, Map<string, 'pass' | 'fail'>>();
  for (const c of chats) {
    const m = pairs.get(c.app) ?? new Map<string, 'pass' | 'fail'>();
    for (const g of c.graded) m.set(`${g.id}@${g.version}`, g.verdict);
    pairs.set(c.app, m);
  }
  const apps = new Map<TallyApp, TallyRow>();
  const rounds = new Map<TallyApp, number>();
  for (const app of new Set([...chats.map(c => c.app), ...ungraded.map(u => u.app)])) {
    rounds.set(app, new Set(chats.filter(c => c.app === app).map(c => c.round)).size + new Set(ungraded.filter(u => u.app === app).map(u => u.round)).size);
  }
  for (const d of dayList) {
    const a = apps.get(d.app) ?? { app: d.app, rounds: rounds.get(d.app) ?? 0, questions: 0, scored: 0, passed: 0, failed: 0, lastRound: d.date, ...barOf(TALLY_HARNESS_APPS.includes(d.app) ? undefined : pairs.get(d.app)) };
    a.questions += d.questions; a.scored += d.scored; a.passed += d.passed; a.failed += d.failed;
    if (d.date > a.lastRound) a.lastRound = d.date;
    apps.set(d.app, a);
  }
  return { apps: [...apps.values()].sort((a, b) => b.questions - a.questions), days: dayList, notCounted, models: modelRows(chats, ungraded, logCounted), versions: versionRows(chats, ungraded, logCounted), questions: questionRows(chats, bank) };
}

const count = (verdicts: Verdict[], v: 'pass' | 'fail') => verdicts.filter(x => x === v).length;

/**
 * CIV-5230 (Ryan: "in tests should there be a tab to see it by ai model too"): per model, the questions asked, graded and
 * right, and the cost where rounds logged it. Rounds that recorded no model (and the TEST-LOG's hand counts) are the
 * `model: null` row, shown as "not recorded"; that row is last.
 */
function modelRows(chats: Chat[], ungraded: { questions: number }[], logTallies: { passed: number; failed: number }[]): TallyModelRow[] {
  const rows = tallyBy(chats, ungraded, logTallies, c => c.model, model => ({ model, questions: 0, scored: 0, passed: 0, failed: 0, costUsd: null } as TallyModelRow), (r, c) => {
    if (c.costUsd !== null) r.costUsd = (r.costUsd ?? 0) + c.costUsd;
  });
  return rows.sort((a, b) => Number(a.model === null) - Number(b.model === null) || b.questions - a.questions || String(a.model).localeCompare(String(b.model)));
}

/**
 * CIV-5231 (Ryan: "do we keep trac of the mcp version too for each version's accuracy"): per Atlas Studio version, the
 * questions asked (CIV-5499), graded and right, from each round's meta serverVersion as recorded. No version recorded is `version: null`
 * ("not recorded"), last. Newest version first.
 */
function versionRows(chats: Chat[], ungraded: { questions: number }[], logTallies: { passed: number; failed: number }[]): TallyVersionRow[] {
  // CIV-5499: hand-run rounds have no meta file to read a version from, as in the model rows.
  const rows = tallyBy(chats, ungraded, logTallies, c => c.version, version => ({ version, questions: 0, scored: 0, passed: 0, failed: 0 } as TallyVersionRow));
  return rows.filter(r => r.scored > 0).sort((a, b) => Number(a.version === null) - Number(b.version === null) || String(b.version).localeCompare(String(a.version), undefined, { numeric: true }));
}

/**
 * CIV-5619: one tally for the model and version rows, keyed by `keyOf`. Hand-run rounds and the old "N of M passed"
 * counts have no saved chat to read a key from, so they go to the `null` row.
 */
function tallyBy<R extends { questions: number; scored: number; passed: number; failed: number }>(chats: Chat[], ungraded: { questions: number }[], logTallies: { passed: number; failed: number }[], keyOf: (c: Chat) => string | null, blank: (key: string | null) => R, extra?: (r: R, c: Chat) => void): R[] {
  const rows = new Map<string | null, R>();
  const row = (key: string | null) => {
    if (!rows.has(key)) rows.set(key, blank(key));
    return rows.get(key)!;
  };
  for (const c of chats) { const r = row(keyOf(c)); r.questions += c.questions; r.passed += count(c.verdicts, 'pass'); r.failed += count(c.verdicts, 'fail'); extra?.(r, c); }
  for (const u of ungraded) row(null).questions += u.questions;
  for (const t of logTallies) { const r = row(null); r.passed += t.passed; r.failed += t.failed; }
  for (const r of rows.values()) r.scored = r.passed + r.failed;
  return [...rows.values()];
}

/**
 * CIV-5500 (Ryan: "So why the fuck would we not make this a section on the page"): one row per bank question asked in a
 * saved round: how often, how it was graded, the average tool calls where chats list them, the average cost where a line
 * logs one, and the last day asked. Most failed first. A question no longer in the bank has no text to show, so no row.
 */
function questionRows(chats: Chat[], bank: BankQuestion[]): TallyQuestionRow[] {
  const mean = (xs: (number | null)[]) => { const k = xs.filter((x): x is number => x !== null); return k.length ? k.reduce((a, b) => a + b, 0) / k.length : null; };
  const rows: TallyQuestionRow[] = [];
  for (const q of bank) {
    const hits = chats.flatMap(c => c.askings.filter(a => a.id === q.id).map(a => ({ ...a, date: c.date })));
    if (!hits.length) continue;
    rows.push({ id: q.id, text: q.question, area: q.group, asked: hits.length, passed: hits.filter(h => h.verdict === 'pass').length, failed: hits.filter(h => h.verdict === 'fail').length, avgCalls: mean(hits.map(h => h.calls)), avgCostUsd: mean(hits.map(h => h.costUsd)), lastAsked: hits.map(h => h.date).sort().at(-1)! });
  }
  return rows.sort((a, b) => b.failed - a.failed || b.asked - a.asked || a.id.localeCompare(b.id, undefined, { numeric: true }));
}
