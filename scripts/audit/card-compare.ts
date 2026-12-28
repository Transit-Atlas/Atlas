#!/usr/bin/env npx tsx
/**
 * CIV-6984 (step 1 of the CIV-6977 refactor): does a change leave every route card, list row and MCP answer as it was?
 * For every agency, route, day and part of the day, the base checkout's code and this one's each read the same published
 * files: card rows, the Shared stretch line, hovered hours, list text, dot colours, "Hide occasional routes", the map's
 * frequency filter, stop cards and MCP answers. Read-only. A refactor step passes only with 0 differences.
 *
 *   git worktree add --detach ../card-base <sha>
 *   ../_tools/run-heavy.sh npx tsx scripts/audit/card-compare.ts --base-src=../card-base --agencies=ripta,barrie
 *   cloud, one of 8 parts: ../_tools/run-heavy.sh --cloud --also <sha> npx tsx scripts/audit/card-compare.ts --base-src=tmp/also/<sha> --shard=0/8
 *
 * --agencies  slugs; left out, every agency in public/data/index.json (npm run build:agency-index)
 * --shard k/m the k-th of m parts of that list
 * --kinds     some of: card rows, shared line, hovered hours, list text, dot colours, hide occasional, frequency filter,
 *             stop cards, mcp (quote the list; default all)
 * --change-src  another checkout as the changed side (card-compare-plant.ts uses it)
 * --data      a folder to keep the downloads and their release in for reruns; left out, each agency's files are deleted once
 *             compared, outside tmp/ so a cloud run doesn't send them back
 * --out       the report folder (default tmp/card-compare/report; give each --shard its own)
 * A base checkout with no card-compare of its own gets a copy of this one; one with an older copy asks fewer questions, so
 * replace it first. Exit 1 on any difference, error, agency not compared, or kind with nothing compared. An agency the release
 * doesn't list yet is named and passes (CIV-7205).
 */
import '../../shared/count-reads.mjs';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { agencyFileKey, TIMETABLE_SUFFIX } from '../../shared/agencyReuse';
import { readReleaseTimetable, sharedTimetableLine, type TimetablePointer } from '../../shared/releaseTimetable';
import { DEFAULT_R2_PUBLIC_URL, releaseMcpPrefix } from '../../shared/rules/paths';
import { compareOutputs, emptyTally, excerpt, failures, KINDS, sortNoFile, type Kind, type Line, type Tally } from './card-compare/diffOutputs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2);
const FLAGS = { '--base-src': 'value', '--change-src': 'value', '--agencies': 'value', '--shard': 'value', '--kinds': 'value', '--data': 'value', '--out': 'value', '--batch': 'value' } as const;
assertKnownFlags(args, FLAGS);
const opt = (name: string) => {
  const joined = args.find(a => a.startsWith(`${name}=`));
  if (joined) return joined.slice(name.length + 1);
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const baseSrc = opt('--base-src');
if (!baseSrc) throw new Error('--base-src=<base checkout> is required.');
const base = resolve(baseSrc), change = resolve(opt('--change-src') ?? ROOT);
if (base === change) throw new Error('The base and the changed side are the same checkout.');
const kinds = (opt('--kinds')?.split(',').map(s => s.trim()) ?? [...KINDS]) as Kind[];
const unknown = kinds.filter(k => !KINDS.includes(k));
if (unknown.length) throw new Error(`Unknown kind: ${unknown.join(', ')}. Kinds: ${KINDS.join(', ')}.`);
const kept = opt('--data');
const dataDir = kept ? resolve(kept) : mkdtempSync(join(tmpdir(), 'card-compare-'));
const outDir = resolve(opt('--out') ?? join(ROOT, 'tmp/card-compare/report'));
const batchSize = Number(opt('--batch') ?? 4);

// A side without the tool (main from before it landed) reads with a copy of this checkout's.
for (const side of [base, change]) {
  const tool = join(side, 'scripts/audit/card-compare');
  if (!existsSync(tool)) cpSync(join(ROOT, 'scripts/audit/card-compare'), tool, { recursive: true });
  const tools = join(side, 'mcp/inProcessTools.ts');
  if (!existsSync(tools)) cpSync(join(ROOT, 'mcp/inProcessTools.ts'), tools);
  if (!existsSync(join(side, 'node_modules'))) symlinkSync(join(ROOT, 'node_modules'), join(side, 'node_modules'));
}

async function getText(url: string): Promise<string | null> {
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (n >= 4) throw new Error(`${url}: ${(e as Error).message}`);
      await new Promise(done => setTimeout(done, 2000 * (n + 1)));
    }
  }
}

mkdirSync(dataDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
// One release for the whole run, kept with the downloads so a rerun reads the same files.
const pointerFile = join(dataDir, 'release.json');
if (!existsSync(pointerFile)) writeFileSync(pointerFile, (await getText(`${DEFAULT_R2_PUBLIC_URL}/atlas/release.json`))!);
const pointer = JSON.parse(readFileSync(pointerFile, 'utf8')) as TimetablePointer;
const local = (name: string) => readFileSync(join(ROOT, 'public/data', name), 'utf8');
for (const name of ['index.json', 'catalog-public.json']) writeFileSync(join(dataDir, name), local(name));

let slugs = opt('--agencies')?.split(',') ?? (JSON.parse(local('index.json')) as { agencies: Array<{ slug: string }> }).agencies.map(a => a.slug);
const shard = opt('--shard')?.split('/').map(Number);
if (shard) slugs = slugs.filter((_s, i) => i % shard[1] === shard[0]);

/** Downloads one agency's files once; false where the release has no route file for it. */
async function fetchAgency(slug: string): Promise<boolean> {
  const files: Array<[string, string]> = [
    [`${slug}.json`, `${DEFAULT_R2_PUBLIC_URL}/${agencyFileKey(pointer, slug)}`],
    [`${slug}-stop-edges.json`, `${DEFAULT_R2_PUBLIC_URL}/${agencyFileKey(pointer, slug, '-stop-edges')}`],
  ];
  for (const [name, url] of files) {
    const file = join(dataDir, name);
    if (existsSync(file)) continue;
    const body = await getText(url);
    if (body == null) continue;
    writeFileSync(`${file}.part`, body);
    renameSync(`${file}.part`, file);
  }
  // CIV-7775: the release's own timetable, never another week's.
  const timetable = join(dataDir, `${slug}${TIMETABLE_SUFFIX}.json`);
  if (!existsSync(timetable)) {
    const body = await readReleaseTimetable(pointer, slug, key => getText(`${DEFAULT_R2_PUBLIC_URL}/${key}`), s => console.error(sharedTimetableLine(pointer.releaseId, [s])));
    if (body != null) { writeFileSync(`${timetable}.part`, body); renameSync(`${timetable}.part`, timetable); }
  }
  return existsSync(join(dataDir, `${slug}.json`));
}

const runSide = (root: string, out: string, batch: string[]) => new Promise<string | null>(done => {
  const env = { ...process.env, ATLAS_MCP_RELEASE: pointer.releaseId, ATLAS_MCP_NOW_AT: nowAt, ATLAS_MCP_TODAY: nowAt.slice(0, 10) };
  const child = spawn(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(root, 'scripts/audit/card-compare/side.ts'), dataDir, out, kinds.join(','), ...batch], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', d => { err = (err + String(d)).slice(-3000); });
  child.on('close', code => done(code === 0 ? null : err || `exit ${code}`));
});
// Both sides read the same "now", or every answer naming today would differ.
const nowFile = join(dataDir, 'now.txt');
if (!existsSync(nowFile)) writeFileSync(nowFile, new Date().toISOString());
const nowAt = readFileSync(nowFile, 'utf8').trim();

const readLines = (file: string): Line[] => gunzipSync(readFileSync(file)).toString('utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Line);
const tally: Tally = emptyTally();
// Every change, one per line, for counting by tool or route; the report keeps only examples.
const changesFile = join(outDir, 'changes.jsonl');
writeFileSync(changesFile, '');
const noFile: string[] = [], skipped: string[] = [];
for (let at = 0; at < slugs.length; at += batchSize) {
  const batch: string[] = [];
  for (const slug of slugs.slice(at, at + batchSize)) {
    try { if (await fetchAgency(slug)) batch.push(slug); else noFile.push(slug); }
    catch (e) { skipped.push(`${slug} (download: ${(e as Error).message.slice(0, 120)})`); }
  }
  if (!batch.length) continue;
  const work = join(outDir, 'work');
  rmSync(work, { recursive: true, force: true });
  const errors = await Promise.all([runSide(base, join(work, 'base'), batch), runSide(change, join(work, 'change'), batch)]);
  if (errors.some(Boolean)) {
    skipped.push(...batch.map(s => `${s} (a side failed)`));
    console.error(errors.filter(Boolean).join('\n'));
  } else {
    for (const slug of batch) compareOutputs(tally, slug, readLines(join(work, 'base', `${slug}.jsonl.gz`)), readLines(join(work, 'change', `${slug}.jsonl.gz`)), c => appendFileSync(changesFile, `${JSON.stringify(c)}\n`));
  }
  rmSync(work, { recursive: true, force: true });
  if (!kept) for (const slug of slugs.slice(at, at + batchSize)) for (const suffix of ['', '-stop-edges', '-timetable']) rmSync(join(dataDir, `${slug}${suffix}.json`), { force: true });
  console.error(`${Math.min(at + batchSize, slugs.length)}/${slugs.length}`);
}

if (!kept) rmSync(dataDir, { recursive: true, force: true });
// CIV-7205: an agency with no route file is a failure unless the release doesn't list it yet. With no list, none is taken as new.
let unreleased: string[] = [];
if (noFile.length) {
  const list = await getText(`${DEFAULT_R2_PUBLIC_URL}/${releaseMcpPrefix(pointer.releaseId)}/manifest.json`);
  if (list == null) skipped.push(...noFile.map(s => `${s} (no route file, and the release's agency list can't be read)`));
  else {
    const known = new Set((JSON.parse(local('index.json')) as { agencies: Array<{ slug: string }> }).agencies.map(a => a.slug));
    const sorted = sortNoFile(noFile, new Set((JSON.parse(list) as { agencies: string[] }).agencies), known);
    skipped.push(...sorted.failed);
    unreleased = sorted.unreleased;
  }
}
const why = failures(tally, kinds, skipped);
const rows = kinds.map(k => `| ${k} | ${tally.compared[k] ?? 0} | ${tally.changed[k] ?? 0} |`);
const examples = tally.examples.map(e => { const [b, c] = excerpt(e.base, e.change); return `### ${e.kind}: ${e.slug}\n\n\`${e.key}\`\n\n- base: ${JSON.stringify(b)}\n- change: ${JSON.stringify(c)}\n`; });
const report = [`# card-compare: ${why.length ? 'DIFFERENT or incomplete' : 'no differences'}`, '',
  `Release ${pointer.releaseId}; ${slugs.length} agencies asked, ${noFile.length} with no published file, ${skipped.length} not compared.`,
  ...(unreleased.length ? ['', `Not compared, not in this release yet: ${unreleased.join(', ')}.`] : []),
  '', '| Output | Compared | Differ |', '|---|---|---|', ...rows, '',
  ...(why.length ? ['## Why', '', ...why.map(w => `- ${w}`), ''] : []), ...(examples.length ? ['## Examples', '', ...examples] : [])].join('\n');
writeFileSync(join(outDir, 'report.md'), report);
writeFileSync(join(outDir, 'tally.json'), JSON.stringify({ release: pointer.releaseId, asked: slugs.length, noFile, skipped, ...tally }));
console.log(report.split('## Examples')[0]);
console.log(`Report: ${join(outDir, 'report.md')}`);
process.exitCode = why.length ? 1 : 0;
