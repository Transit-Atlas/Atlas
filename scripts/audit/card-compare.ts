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
 * --timetable CIV-7307: say for each changed route card and stop card line whether the new words are closer to the
 *             agency's timetable, the same or further (card-timetable/closer.ts has what "closer" means). Its value is a
 *             folder of <slug>.zip, or "archive" (needs the R2 keys). Only --kinds asked for are compared as well. Writes
 *             timetable.md and timetable.json; exit 1 on a line further off, or when nothing was judged. The base needs
 *             shared/measuringStop.ts's rowOwnStop (CIV-6986), or its side fails.
 * --change-data  with --timetable: a folder of rebuilt files (<slug>.json, stop edges beside it or in stop-edges/) for the
 *             changed side, such as a dry run's; the two checkouts may then be the same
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
import { forgetSavedMarks } from '../../shared/steadyCardRows';
import { changesSummary, changesText, emptyChanges, judgedNothing } from './card-timetable/changes';
import { timetableAgency } from './card-compare/timetableRun';
import { compareOutputs, emptyTally, excerpt, failures, KINDS, sortNoFile, type Kind, type Line, type Tally } from './card-compare/diffOutputs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2);
const FLAGS = { '--base-src': 'value', '--change-src': 'value', '--agencies': 'value', '--shard': 'value', '--kinds': 'value', '--data': 'value', '--out': 'value', '--batch': 'value', '--timetable': 'value', '--change-data': 'value' } as const;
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
for (const side of [base, change]) if (!existsSync(join(side, 'package.json'))) throw new Error(`No checkout at ${side}.`);
const timetable = opt('--timetable'), changeData = opt('--change-data');
if (changeData && !timetable) throw new Error('--change-data is read by --timetable only.');
if (base === change && !changeData) throw new Error('The base and the changed side are the same checkout.');
const kinds = (opt('--kinds')?.split(',').map(s => s.trim()) ?? (timetable ? [] : [...KINDS])) as Kind[];
const unknown = kinds.filter(k => !KINDS.includes(k));
if (unknown.length) throw new Error(`Unknown kind: ${unknown.join(', ')}. Kinds: ${KINDS.join(', ')}.`);
const kept = opt('--data');
const dataDir = kept ? resolve(kept) : mkdtempSync(join(tmpdir(), 'card-compare-'));
const outDir = resolve(opt('--out') ?? join(ROOT, 'tmp/card-compare/report'));
const batchSize = Number(opt('--batch') ?? 4);

// --timetable reads both sides' lines with this checkout's reader, each from a copy beside that side's own card code: an older
// reader lists fewer stops, and each stop it left out would count as a new line. As deep as scripts/audit, for its imports.
const READER = `tmp/claims-reader-${process.pid}`;
process.on('exit', () => { for (const side of [base, change]) rmSync(join(side, READER), { recursive: true, force: true }); });

// A side without the tool (main from before it landed) reads with a copy of this checkout's.
for (const side of [base, change]) {
  const tool = join(side, 'scripts/audit/card-compare');
  if (!existsSync(tool)) cpSync(join(ROOT, 'scripts/audit/card-compare'), tool, { recursive: true });
  const tools = join(side, 'mcp/inProcessTools.ts');
  if (!existsSync(tools)) cpSync(join(ROOT, 'mcp/inProcessTools.ts'), tools);
  if (timetable) {
    for (const file of ['card-compare/claimSide.ts', 'card-compare/claimLines.ts', 'card-timetable/lines.ts', 'stopCardDiffs.ts']) {
      cpSync(join(ROOT, 'scripts/audit', file), join(side, READER, file), { recursive: true });
    }
  }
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

/** CIV-7730: or both sides would read the release's saved marks, and a change to the code behind them would not show. */
function withoutSavedMarks(body: string): string {
  const file = JSON.parse(body) as GeoJSON.FeatureCollection;
  forgetSavedMarks(file.features);
  return JSON.stringify(file);
}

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
    writeFileSync(`${file}.part`, name === `${slug}.json` ? withoutSavedMarks(body) : body);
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

const runScript = (root: string, script: string, args: string[]) => new Promise<string | null>(done => {
  const env = { ...process.env, ATLAS_MCP_RELEASE: pointer.releaseId, ATLAS_MCP_NOW_AT: nowAt, ATLAS_MCP_TODAY: nowAt.slice(0, 10) };
  const child = spawn(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(root, script), ...args], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] });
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
const changes = emptyChanges();
// Every change, one per line, for counting by tool or route; the report keeps only examples.
const changesFile = join(outDir, 'changes.jsonl');
writeFileSync(changesFile, '');
const noFile: string[] = [], skipped: string[] = [];

/** The changed side's data for a batch: the shared downloads, with --change-data's rebuilt files over them. */
function changedData(dir: string, batch: string[]): string[] {
  mkdirSync(dir, { recursive: true });
  for (const name of ['index.json', 'catalog-public.json']) cpSync(join(dataDir, name), join(dir, name));
  return batch.filter(slug => {
    const from = resolve(changeData!);
    if (!existsSync(join(from, `${slug}.json`))) { skipped.push(`${slug} (not in --change-data)`); return false; }
    cpSync(join(from, `${slug}.json`), join(dir, `${slug}.json`));
    const edges = [join(from, `${slug}-stop-edges.json`), join(from, 'stop-edges', `${slug}-stop-edges.json`)].find(f => existsSync(f));
    // A side read without the stop edges the other has would differ for that alone.
    if (!edges && existsSync(join(dataDir, `${slug}-stop-edges.json`))) { skipped.push(`${slug} (no stop edges in --change-data)`); return false; }
    if (edges) cpSync(edges, join(dir, `${slug}-stop-edges.json`));
    if (existsSync(join(dataDir, `${slug}-timetable.json`))) cpSync(join(dataDir, `${slug}-timetable.json`), join(dir, `${slug}-timetable.json`));
    return true;
  });
}

for (let at = 0; at < slugs.length; at += batchSize) {
  let batch: string[] = [];
  for (const slug of slugs.slice(at, at + batchSize)) {
    try { if (await fetchAgency(slug)) batch.push(slug); else noFile.push(slug); }
    catch (e) { skipped.push(`${slug} (download: ${(e as Error).message.slice(0, 120)})`); }
  }
  if (!batch.length) continue;
  const work = join(outDir, 'work');
  rmSync(work, { recursive: true, force: true });
  const afterData = changeData ? join(work, 'change-data') : dataDir;
  if (changeData) batch = changedData(afterData, batch);
  const sides = [{ root: base, out: join(work, 'base'), data: dataDir }, { root: change, out: join(work, 'change'), data: afterData }];
  const errors = !batch.length ? [] : await Promise.all(sides.flatMap(s => [
    ...(kinds.length ? [runScript(s.root, 'scripts/audit/card-compare/side.ts', [s.data, s.out, kinds.join(','), ...batch])] : []),
    ...(timetable ? [runScript(s.root, `${READER}/card-compare/claimSide.ts`, [s.data, s.out, changeData ? '0' : '1', ...batch])] : []),
  ]));
  if (errors.some(Boolean)) {
    skipped.push(...batch.map(s => `${s} (a side failed)`));
    console.error(errors.filter(Boolean).join('\n'));
  } else {
    for (const slug of batch) {
      if (kinds.length) compareOutputs(tally, slug, readLines(join(sides[0].out, `${slug}.jsonl.gz`)), readLines(join(sides[1].out, `${slug}.jsonl.gz`)), c => appendFileSync(changesFile, `${JSON.stringify(c)}\n`));
      if (!timetable) continue;
      const side = (s: (typeof sides)[number]) => ({ claims: join(s.out, `${slug}.claims.json.gz`), data: s.data });
      try {
        await timetableAgency(changes, {
          root: ROOT, slug, before: side(sides[0]), after: side(sides[1]), zips: timetable === 'archive' ? undefined : resolve(timetable),
          releaseDate: String((pointer as AgencyFilePointer & { generatedAt: string }).generatedAt).slice(0, 10).replace(/-/g, ''),
        });
      } catch (e) { skipped.push(`${slug} (timetable: ${(e as Error).message.slice(0, 120)})`); }
    }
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
const report = [`# card-compare: ${why.length ? 'DIFFERENT or incomplete' : kinds.length ? 'no differences' : 'no outputs compared, see timetable.md'}`, '',
  `Release ${pointer.releaseId}; ${slugs.length} agencies asked, ${noFile.length} with no published file, ${skipped.length} not compared.`,
  ...(unreleased.length ? ['', `Not compared, not in this release yet: ${unreleased.join(', ')}.`] : []),
  '', '| Output | Compared | Differ |', '|---|---|---|', ...rows, '',
  ...(why.length ? ['## Why', '', ...why.map(w => `- ${w}`), ''] : []), ...(examples.length ? ['## Examples', '', ...examples] : [])].join('\n');
writeFileSync(join(outDir, 'report.md'), report);
writeFileSync(join(outDir, 'tally.json'), JSON.stringify({ release: pointer.releaseId, asked: slugs.length, noFile, skipped, ...tally }));
console.log(report.split('## Examples')[0]);
console.log(`Report: ${join(outDir, 'report.md')}`);
if (timetable) {
  writeFileSync(join(outDir, 'timetable.md'), changesText(changes));
  writeFileSync(join(outDir, 'timetable.json'), JSON.stringify(changes));
  console.log(changesSummary(changes));
  console.log(`Every line further off: ${join(outDir, 'timetable.md')}`);
}
process.exitCode = why.length || (timetable && (judgedNothing(changes) || changes.total.further)) ? 1 : 0;
