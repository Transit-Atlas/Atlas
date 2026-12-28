/**
 * CIV-5875 (Atlas-Internal#1843): the local server reads the hosted release's split MCP files (CIV-2914), so an agency the
 * MCP may answer for on this Mac but the split doesn't carry had nothing behind it: one whose MCP setting is "mac", or one
 * just opened (Spokane, CIV-5877) until the next release build splits it. Here, on the Mac only, those agencies get split
 * files built from the release's own route files (public on the map), with the same build the release uses, read on top
 * of the hosted split. The hosted Worker and the release build never import this file (its guard test).
 */
import '../scripts/ops/count-reads.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join, resolve } from 'node:path';
import type { AtlasStore } from '../shared/mcpStore';
import { mayRedistribute } from '../shared/rules/redistribution';
import { R2_PUBLIC_URL } from '../shared/config';
import { releaseAgenciesPrefix, releasePrefixOf } from '../shared/rules/paths';
import { agencyFileKey, TIMETABLE_SUFFIX } from '../shared/agencyReuse';
import { readReleaseTimetable, sharedTimetableLine, type TimetablePointer } from '../shared/releaseTimetable';
import { ATLAS_ROOT } from './diskStore';

/** The catalog's agencies the MCP may answer for where this process runs that the split has no files for. */
export async function missingFromSplit(split: AtlasStore): Promise<string[]> {
  const have = await split.available();
  return (await split.catalog()).map(a => a.slug).filter(slug => !have.has(slug) && mayRedistribute(slug));
}

/**
 * The hosted split with the agencies it lacks read from their own store: a call naming one of `slugs` goes to `extra`,
 * every other call to `base`; the lists of agencies (available, meta, places) are the two together.
 */
export function overlayStore(base: AtlasStore, extra: AtlasStore, slugs: ReadonlySet<string>): AtlasStore {
  const ours = <T>(m: Map<string, T> | Record<string, T> | null | undefined): Array<[string, T]> =>
    (m instanceof Map ? [...m] : Object.entries(m ?? {})).filter(([slug]) => slugs.has(slug));
  const merged: Partial<AtlasStore> = {
    async available() { return new Set([...await base.available(), ...[...await extra.available()].filter(s => slugs.has(s))]); },
    async meta() { return new Map([...await base.meta(), ...ours(await extra.meta())]); },
    async agencyPlaces() {
      const own = (await base.agencyPlaces?.()) ?? null;
      const more = ours((await extra.agencyPlaces?.()) ?? null);
      return own || more.length ? { ...own, ...Object.fromEntries(more) } : null;
    },
  };
  return new Proxy(base, {
    get(target, key, receiver) {
      if (key in merged) return merged[key as keyof AtlasStore];
      const own = Reflect.get(target, key, receiver);
      if (typeof own !== 'function') return own;
      const alt = (extra as unknown as Record<PropertyKey, unknown>)[key];
      return (...args: unknown[]) => (typeof args[0] === 'string' && slugs.has(args[0]) && typeof alt === 'function'
        ? alt.apply(extra, args) : own.apply(target, args));
    },
  });
}

const DOWNLOAD_TIMEOUT_MS = 60_000;
/** The route-file pieces the split build reads next to an agency's route file; the route file itself is required. */
const ROUTE_FILE_PARTS = ['', '-stop-edges'] as const;

/**
 * The folder of split files for the agencies the split lacks in a release, built once per release build (`stamp`) under
 * tmp/mac-mcp and reused across restarts; older builds are removed. Null when none could be built (the server then says,
 * as before, that it can't answer for them).
 */
export async function macSplitFolder(releaseId: string, stamp: string, slugs: string[], log: (line: string) => void): Promise<string | null> {
  const root = join(ATLAS_ROOT, 'tmp/mac-mcp');
  const name = `${releaseId}-${stamp.replace(/[^0-9A-Za-z]/g, '')}`;
  const done = join(root, name, 'split');
  if (existsSync(join(done, 'manifest.json'))) return done;
  const work = join(root, `${name}.building-${process.pid}`);
  rmSync(work, { recursive: true, force: true });
  const routes = join(work, 'routes');
  mkdirSync(routes, { recursive: true });
  const got: string[] = [];
  // CIV-6370: the release's manifest names, in agencyReuse, an earlier release holding an agency's files.
  const manifest = await fetch(`${R2_PUBLIC_URL}/${releasePrefixOf({ releaseId })}/manifest.json`, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    .then(res => (res.ok ? res.json() as Promise<Partial<TimetablePointer>> : null)).catch(() => null);
  const pointer: TimetablePointer = { releaseId, agencyPrefix: releaseAgenciesPrefix(releaseId), agencyReuse: manifest?.agencyReuse, agencyTimetables: manifest?.agencyTimetables, sourcePrefix: manifest?.sourcePrefix };
  for (const slug of slugs) {
    for (const part of ROUTE_FILE_PARTS) {
      const res = await fetch(`${R2_PUBLIC_URL}/${agencyFileKey(pointer, slug, part)}`, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }).catch(() => null);
      if (res?.ok) writeFileSync(join(routes, `${slug}${part}.json`), Buffer.from(await res.arrayBuffer()));
      else if (part === '') log(`no route file for ${slug} in ${releaseId} (${res?.status ?? 'unreachable'})`);
    }
    const timetable = await readReleaseTimetable(pointer, slug, async key => {
      const res = await fetch(`${R2_PUBLIC_URL}/${key}`, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`); // never another week's timetable because one read failed
      return res.text();
    }, s => log(sharedTimetableLine(releaseId, [s]))).catch(e => { log(`the timetable of ${slug} couldn't be read, so its trips are left out (${e instanceof Error ? e.message : e})`); return null; });
    if (timetable != null) writeFileSync(join(routes, `${slug}${TIMETABLE_SUFFIX}.json`), timetable);
    if (existsSync(join(routes, `${slug}.json`))) got.push(slug);
  }
  if (!got.length) { rmSync(work, { recursive: true, force: true }); return null; }
  const ok = await new Promise<boolean>(done => {
    const child = spawn(process.execPath, [resolve(ATLAS_ROOT, 'node_modules/tsx/dist/cli.mjs'), resolve(ATLAS_ROOT, 'mcp/macSplit.ts'), join(work, 'split'), ...got], {
      cwd: ATLAS_ROOT,
      // stdout is the MCP protocol channel: the build's output never reaches it.
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, ATLAS_ROOT, ATLAS_MCP_DATA_DIR: routes, ATLAS_MCP_RELEASE: releaseId },
    });
    // A low priority, as the release build runs (nice 15), so a build never slows the Mac.
    if (child.pid) try { setPriority(child.pid, 15); } catch { /* left at normal priority */ }
    let tail = '';
    child.stderr.on('data', (b: Buffer) => { tail = (tail + b.toString()).slice(-2000); });
    child.on('error', () => done(false));
    child.on('exit', code => { if (code !== 0) log(`the Mac-only build failed (${code}): ${tail.trim().split('\n').slice(-3).join(' | ')}`); done(code === 0); });
  });
  if (!ok) { rmSync(work, { recursive: true, force: true }); return null; }
  rmSync(routes, { recursive: true, force: true });
  rmSync(join(root, name), { recursive: true, force: true });
  renameSync(work, join(root, name));
  for (const old of readdirSync(root)) if (old !== name && !old.includes('.building-')) rmSync(join(root, old), { recursive: true, force: true });
  return done;
}
