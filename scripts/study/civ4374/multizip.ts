/**
 * CIV-4374 study (read-only; never writes R2): for History periods that several archived zips are named by, list each
 * candidate zip (full sha256, bytes), say whether they are byte-identical, and when they differ rebuild the period from
 * each candidate alone under today's rules (the pinned backfill, as history-rebuild.yml runs it) and compare the rebuilt
 * sidecar with the published one. Also reads each candidate's coverage of the sidecar's anchor week.
 * The summary holds counts and hashes only, never per-route figures.
 *   npx tsx scripts/study/civ4374/multizip.ts <out-dir> <slug>:<period> ...
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pickZipSource } from '../../../pipeline/history-v2-fetch-pinned';
import { r2GetArchive, r2GetArchiveBuffer, r2ListArchive } from '../../../pipeline/r2';
import { readQualityRows, tripsByDate } from '../../../pipeline/historyRefQuality';
import { feedSetSha256 } from '../../../pipeline/feedPeek';
import { diffJson } from '../../../pipeline/historyV2Replace';

interface Published { refDate: string; refDateQuality?: { weekStart?: string }; feedSha256?: string; mainZipSha256?: string; routes?: Record<string, unknown> }

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
const toMs = (d: string) => Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T12:00:00Z`);
function mondayOf(d: string): string { const dow = new Date(toMs(d)).getUTCDay(); return ymd(toMs(d) - ((dow + 6) % 7) * 86400000); }

const [outArg, ...specs] = process.argv.slice(2);
if (!outArg || specs.length === 0) throw new Error('Usage: multizip.ts <out-dir> <slug>:<period> ...');
const out = resolve(outArg);
const lines: string[] = [];
const say = (s: string) => { lines.push(s); console.log(s); };

for (const spec of specs) {
  const [slug, period] = spec.split(':');
  const keys = await r2ListArchive(`gtfs/archive/${slug}/`);
  const body = await r2GetArchive(`history-v2/${slug}/${period}.json`);
  if (body == null) { say(`${slug} ${period}: no published sidecar`); continue; }
  const sc = JSON.parse(body) as Published;
  const pubDir = resolve(out, slug, period, 'published');
  mkdirSync(resolve(pubDir, 'history-v2', slug), { recursive: true });
  writeFileSync(resolve(pubDir, 'history-v2', slug, `${period}.json`), body);
  // The same rule as the fetch: archived zips named by the period key (the hash shortcut is skipped to list them all).
  const cands = pickZipSource(period, sc.refDate, undefined, keys, null).candidates;
  const bufs = new Map<string, Buffer>();
  for (const k of cands) { const b = await r2GetArchiveBuffer(k); if (b) bufs.set(k, b); }
  const shas = new Map([...bufs].map(([k, b]) => [k, createHash('sha256').update(b).digest('hex')]));
  const identical = new Set(shas.values()).size <= 1;
  const week = sc.refDateQuality?.weekStart ?? mondayOf(sc.refDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => ymd(toMs(week) + i * 86400000));
  say(`${slug} ${period}: ${cands.length} archived zip(s) named by the period key, ${bufs.size} downloaded, ${identical ? 'byte-identical' : 'NOT byte-identical'}; published refDate ${sc.refDate}, anchor week ${week}${sc.refDateQuality?.weekStart ? '' : ' (no stored weekStart: Monday of refDate)'}, ${Object.keys(sc.routes ?? {}).length} routes`);
  for (const [i, [key, buf]] of [...bufs].entries()) {
    const tbd = tripsByDate(await readQualityRows(buf));
    const inWindow = weekDays.filter(d => tbd.has(d)).length;
    const weekTrips = weekDays.reduce((n, d) => n + (tbd.get(d) ?? 0), 0);
    const covers = weekDays.every(d => (tbd.get(d) ?? 0) > 0);
    const matches = [sc.mainZipSha256 && shas.get(key)!.startsWith(sc.mainZipSha256.slice(0, 16)) ? 'mainZipSha256' : '', sc.feedSha256 && feedSetSha256([buf]) === sc.feedSha256 ? 'feedSha256' : ''].filter(Boolean).join('+') || 'no sidecar hash';
    let rebuild = 'not rebuilt (zips identical)';
    if (!identical) {
      const dir = resolve(out, slug, period, `cand-${i}`);
      mkdirSync(resolve(dir, 'zips'), { recursive: true });
      writeFileSync(resolve(dir, 'zips', `${period}.zip`), buf);
      const run = spawnSync('npx', ['tsx', 'pipeline/backfill-history-v2.ts', '--slug', slug, '--zip-dir', resolve(dir, 'zips'), '--out-dir', resolve(dir, 'rebuilt'), '--pin-from', pubDir], {
        env: { ...process.env, ATLAS_HISTORY_V2: '1', ATLAS_HISTORY_WEEKEND_PERIODS: slug }, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 90 * 60 * 1000,
      });
      const log = `${run.stdout ?? ''}${run.stderr ?? ''}`;
      writeFileSync(resolve(dir, 'backfill.log'), log);
      const rebuiltPath = resolve(dir, 'rebuilt', 'full-rebuild', 'history-v2', slug, `${period}.json`);
      if (!existsSync(rebuiltPath)) {
        rebuild = `no rebuild (${log.split('\n').filter(l => /NOT PINNABLE|FAILED|Error/.test(l)).slice(0, 2).join(' | ').slice(0, 300) || `exit ${run.status}`})`;
      } else {
        const changes = diffJson(JSON.parse(body), JSON.parse(readFileSync(rebuiltPath, 'utf8')));
        const routes = new Set(changes.map(c => /^routes\.([^.]+)/.exec(c.path)?.[1]).filter(Boolean));
        const top = changes.filter(c => !c.path.startsWith('routes.')).length;
        rebuild = changes.length === 0 ? 'rebuild identical to published' : `rebuild differs: ${routes.size} routes / ${changes.length - top} route fields${top ? ` / ${top} top-level fields` : ''}`;
      }
    }
    say(`  cand ${i + 1}/${bufs.size} ${key.slice(key.lastIndexOf('/') + 1)} sha256 ${shas.get(key)} ${buf.length} bytes; matches ${matches}; anchor week: ${inWindow}/7 days in its window, ${covers ? 'covers' : 'does NOT cover'} it, ${weekTrips} trips (${tbd.get(sc.refDate) ?? 0} on refDate); ${rebuild}`);
  }
}
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'multizip-summary.txt'), `${lines.join('\n')}\n`);
