/**
 * CIV-3199 (Ryan, 2026-12-10, picked 1: "Think long-term"): the MCP's fixed-answer deploy gate. No AI: every call in
 * calls.json runs against a frozen snapshot of open agencies' published files (data/), rebuilt into the MCP's split files
 * with this checkout's code, and its text must match its pin (pins/<id>.txt) exactly. The data never moves between rolls, so
 * only a code change can change an answer; the daily deploy stops before the MCP deploys when one does.
 *
 *   npx tsx mcp/gate/gate.ts                 check every call against its pin (CI, the daily deploy)
 *   npx tsx mcp/gate/gate.ts --update        rewrite the pins (and tmp/mcp-gate/pins-diff.md) after a change meant to move answers
 *   npx tsx mcp/gate/gate.ts --roll live     take a new snapshot of snapshot.json's agencies from the live release, then --update
 *   add --only <id,id> to run a few calls
 *
 * Pins change only through --update or --roll; a commit that changes a pin says why on an "MCP-pins:" line
 * (.githooks/commit-msg), and the reviewer reads `git diff main -- mcp/gate/pins` (one file per answer, CIV-5200).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { mayRedistribute } from '../../shared/rules/redistribution';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { mcpAnswerLines } from '../../shared/mcpAnswerLines';
import { GATE_DATA_CAP_BYTES, PINS_DIR, formatPin, gateDiff, pinIds, readPins, type GateCall, type GatePin, type GateSnapshot } from './gateFiles';

const flags = process.argv.slice(2);
assertKnownFlags(flags, { '--update': 'flag', '--roll': 'value', '--only': 'value' });
const opt = (name: string) => { const i = flags.indexOf(name); return i >= 0 ? flags[i + 1] : undefined; };
const roll = opt('--roll');
const update = flags.includes('--update') || roll != null;
const only = opt('--only')?.split(',').map(s => s.trim()).filter(Boolean);

const ROOT = resolve(import.meta.dirname, '..', '..');
const GATE = resolve(import.meta.dirname);
const DATA = join(GATE, 'data');
const WORK = join(ROOT, 'tmp', 'mcp-gate');
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const snapshotFile = join(GATE, 'snapshot.json');
const snapshot = readJson<GateSnapshot>(snapshotFile);
const calls = readJson<GateCall[]>(join(GATE, 'calls.json'));
const pinsDir = join(GATE, PINS_DIR);
// The Live tools never read recordings here: every Live answer is its "no recordings" note (manager, 2026-12-10).
const LIVE_BASE = 'https://live.mcp-gate.invalid';

const refused = snapshot.agencies.filter(a => !mayRedistribute(a.slug, 'public')).map(a => a.slug);
if (refused.length) throw new Error(`The snapshot may hold only agencies the MCP may serve to other tools; not: ${refused.join(', ')}.`);

const gz = (name: string, body: string) => writeFileSync(join(DATA, `${name}.gz`), gzipSync(body, { level: 9 }));
const ungz = (name: string) => gunzipSync(readFileSync(join(DATA, `${name}.gz`))).toString('utf8');

async function getText(url: string): Promise<string | null> {
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** --roll: the snapshot agencies' route files (and timetables where listed), their catalog rows and History entries. */
async function takeSnapshot(which: string): Promise<void> {
  const base = DEFAULT_R2_PUBLIC_URL;
  const pointer = JSON.parse((await getText(`${base}/atlas/release.json`))!) as AgencyFilePointer;
  if (which !== 'live' && which !== pointer.releaseId) throw new Error(`Only the live release (${pointer.releaseId}) can be rolled to: older releases are pruned.`);
  rmSync(DATA, { recursive: true, force: true });
  mkdirSync(DATA, { recursive: true });
  const slugs = new Set(snapshot.agencies.map(a => a.slug));
  for (const a of snapshot.agencies) {
    const route = await getText(`${base}/${agencyFileKey(pointer, a.slug)}`); // CIV-6370: where the release holds it
    if (route == null) throw new Error(`${a.slug}: no route file in ${pointer.releaseId}.`);
    gz(`${a.slug}.json`, route);
    if (a.timetable) {
      const tt = await getText(`${base}/atlas/${a.slug}-timetable.json`);
      if (tt == null) throw new Error(`${a.slug}: no timetable.`);
      gz(`${a.slug}-timetable.json`, tt);
    }
  }
  const catalog = readJson<{ agencies: Array<{ slug: string }> }>(join(ROOT, 'public/data/catalog-public.json'));
  // A few catalog rows with no files (an agency closed to other tools), so the refusal notes are pinned too.
  const rowsOnly = new Set(snapshot.catalogOnly ?? []);
  gz('catalog-public.json', JSON.stringify({ ...catalog, agencies: catalog.agencies.filter(a => slugs.has(a.slug) || rowsOnly.has(a.slug)) }));
  const history = JSON.parse((await getText(`${base}/atlas/history-config.json`))!) as Array<{ slug: string }>;
  gz('history-config.json', JSON.stringify(history.filter(h => slugs.has(h.slug))));
  // The site's coverage totals (list_agencies' country and region counts) freeze with the snapshot too: data PRs rewrite them.
  gz('atlas-coverage.json', readFileSync(join(ROOT, 'shared/data/atlas-coverage.json'), 'utf8'));
  writeFileSync(snapshotFile, `${JSON.stringify({ ...snapshot, releaseId: pointer.releaseId, rolledAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
  snapshot.releaseId = pointer.releaseId;
}

/** The snapshot laid out as the MCP's build scripts read it, then built into split files with this checkout's code. */
function buildSplit(): string {
  rmSync(WORK, { recursive: true, force: true });
  const root = join(WORK, 'root'), routes = join(WORK, 'routes'), out = join(WORK, 'split');
  for (const d of [join(root, 'public/data'), routes, join(WORK, 'no-feeds')]) mkdirSync(d, { recursive: true });
  // A root of its own, so nothing on this machine (preview caches, Studio files, downloaded feeds) reaches the answers.
  writeFileSync(join(root, 'public/data/catalog-public.json'), ungz('catalog-public.json'));
  symlinkSync(join(ROOT, 'config'), join(root, 'config'));
  writeFileSync(join(WORK, 'history-config.json'), ungz('history-config.json'));
  for (const a of snapshot.agencies) {
    writeFileSync(join(routes, `${a.slug}.json`), ungz(`${a.slug}.json`));
    if (a.timetable) writeFileSync(join(routes, `${a.slug}-timetable.json`), ungz(`${a.slug}-timetable.json`));
  }
  const env = { ...process.env, ATLAS_ROOT: root, ATLAS_MCP_DATA_DIR: routes, ATLAS_MCP_HISTORY_FILE: join(WORK, 'history-config.json'), ATLAS_MCP_RELEASE: snapshot.releaseId, ATLAS_MCP_FEEDS_DIR: join(WORK, 'no-feeds') };
  const run = spawnSync(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'mcp/splitRelease.ts'), out], { env, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`mcp/splitRelease.ts failed (exit ${run.status}):\n${run.stderr.slice(-2000)}`);
  return out;
}

/** Network reads the tools make outside the split files (on-demand zones): recorded on --roll, served from the snapshot after. */
function installFetch(recording: boolean): () => void {
  const file = 'fetch.json';
  const recorded: Record<string, { status: number; body: string }> = !recording && existsSync(join(DATA, `${file}.gz`)) ? JSON.parse(ungz(file)) : {};
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(url).origin === LIVE_BASE) return new Response('', { status: 404 });
    if (!recording) {
      const hit = recorded[url];
      if (!hit) throw new Error(`The gate read ${url}, which isn't in its snapshot: roll the snapshot (--roll live) to record it.`);
      return new Response(hit.body, { status: hit.status });
    }
    const res = await real(input, init);
    const body = await res.text();
    recorded[url] = { status: res.status, body };
    return new Response(body, { status: res.status, headers: res.headers });
  }) as typeof fetch;
  return () => { globalThis.fetch = real; if (recording) gz(file, JSON.stringify(Object.fromEntries(Object.entries(recorded).sort(([x], [y]) => x.localeCompare(y))))); };
}

async function runCalls(split: string, recording: boolean): Promise<GatePin[]> {
  process.env.ATLAS_MCP_NOW_AT = String(snapshot.nowAt);
  // Atlas-Internal#1603: end-date wording reads the day the snapshot was rolled, not the real date, so pins don't drift.
  process.env.ATLAS_MCP_TODAY = snapshot.rolledAt;
  process.env.ATLAS_MCP_LIVE_BASE = LIVE_BASE;
  // The Live recordings are never read, here or in CI: Live's files (route_speed, network_slow_spots, the segments
  // route_now reads) come from an empty folder instead of the private bucket, whose read-only keys this Mac has and CI
  // doesn't, so every Live call pins its no-recordings note wherever the gate runs (the Live split files: LIVE_BASE).
  const noLive = join(WORK, 'no-live');
  rmSync(noLive, { recursive: true, force: true });
  mkdirSync(noLive, { recursive: true });
  process.env.LIVE_SEGMENTS_DIR = noLive;
  process.env.ATLAS_MCP_NOW_DIR = noLive;
  for (const key of ['R2_LIVE_READ_ACCESS_KEY_ID', 'R2_LIVE_READ_SECRET_ACCESS_KEY', 'MCP_LIVE_BUCKET', 'ATLAS_MCP_R2_READ_ACCOUNT_ID', 'ATLAS_MCP_R2_READ_KEY_ID', 'ATLAS_MCP_R2_READ_SECRET']) delete process.env[key];
  const restore = installFetch(recording);
  try {
    const data = await import('../atlasData');
    const { splitStore } = await import('../../shared/mcpSplitStore');
    const { folderReader } = await import('../folderReader');
    const { splitLiveReader, useLiveReader } = await import('../liveData');
    const { serverHandlers } = await import('../serverTools');
    const { runTool } = await import('../rpc');
    data.useStore(splitStore(folderReader(split)));
    // The coverage totals from the snapshot, not the committed file a data refresh rewrites (bot PRs #2353, #2354 stalled on it).
    const { useSiteCoverage } = await import('../regionTotals');
    useSiteCoverage(JSON.parse(ungz('atlas-coverage.json')));
    useLiveReader(splitLiveReader(async () => null));
    const handlers = serverHandlers as Record<string, (args: Record<string, unknown>) => unknown>;
    const out: GatePin[] = [];
    for (const c of calls) {
      if (only && !only.includes(c.id)) continue;
      const handler = handlers[c.tool];
      const result = handler ? await runTool(handler, c.args) : { ok: false, text: `No tool named ${c.tool}.` };
      out.push({ id: c.id, ok: result.ok, text: mcpAnswerLines(result.text) });
    }
    return out;
  } finally { restore(); }
}

function dataBytes(): number {
  return readdirSync(DATA).reduce((n, f) => n + statSync(join(DATA, f)).size, 0);
}

const ids = calls.map(c => c.id);
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) throw new Error(`Call ids must be unique: ${[...new Set(dupes)].join(', ')}.`);
if (roll) await takeSnapshot(roll);
const split = buildSplit();
// CIV-6370 fix 3: the answers are read from packs, the layout a release publishes, so a packing fault changes a pin.
await (await import('../packFolder')).packFolder(split);
const got = await runCalls(split, roll != null);
const before = readPins(pinsDir);
const diff = gateDiff(before, got, only ? new Set(only) : null);

if (update) {
  const kept = only ? before.filter(p => !only.includes(p.id)) : [];
  const next = [...kept, ...got].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  mkdirSync(pinsDir, { recursive: true });
  const keep = new Set(next.map(p => p.id));
  for (const id of pinIds(readdirSync(pinsDir))) if (!keep.has(id)) unlinkSync(join(pinsDir, `${id}.txt`));
  for (const p of next) {
    const file = join(pinsDir, `${p.id}.txt`);
    const body = formatPin(p);
    if (!existsSync(file) || readFileSync(file, 'utf8') !== body) writeFileSync(file, body);
  }
  mkdirSync(WORK, { recursive: true });
  writeFileSync(join(WORK, 'pins-diff.md'), diff.markdown(snapshot.releaseId));
  const bytes = dataBytes();
  console.log(`Pins: ${next.length} written, ${diff.changed.length} changed, ${diff.added.length} new, ${diff.removed.length} gone (tmp/mcp-gate/pins-diff.md; git diff -- mcp/gate/pins). Snapshot ${(bytes / 1e6).toFixed(2)} MB.`);
  if (bytes > GATE_DATA_CAP_BYTES) { console.error(`The snapshot is over its ${GATE_DATA_CAP_BYTES / 1e6} MB cap: take agencies out of snapshot.json.`); process.exitCode = 1; }
} else if (diff.changed.length || diff.added.length || (!only && diff.removed.length)) {
  console.error(diff.text());
  console.error(`MCP gate: ${diff.changed.length} answers changed, ${diff.added.length} calls with no pin, ${only ? 0 : diff.removed.length} pins with no call (of ${got.length}). If the change is meant, run npm run mcp-gate:update and commit mcp/gate/pins with an "MCP-pins:" line.`);
  process.exitCode = 1;
} else console.log(`MCP gate: all ${got.length} answers match their pins (snapshot ${snapshot.releaseId}).`);
