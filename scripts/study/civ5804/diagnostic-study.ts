/**
 * CIV-5804 study (read-only; never writes R2): runs the GTFS diagnostic (pipeline/gtfs-diagnostic.ts) and
 * MobilityData's validator on known gate cases and ordinary refresh pairs, and records which checks each raised.
 * The summary holds check names, counts and run times only, never per-route figures.
 *
 *   npx tsx scripts/study/civ5804/diagnostic-study.ts <out-dir> <validator.jar|-> <case> ...
 *
 * A case is <kind>:<slug>:<expected check or ->:<source>, where source is
 *   archive@YYYYMMDD  the newest archived zip uploaded on or before that day, read as of that day, against the
 *                     archived zip before it (a let-through hold: the held zip was archived when it went out);
 *   current           the agency's feed URL today, against its newest archived zip (a hold still in place: a held
 *                     zip is never archived);
 *   latest            the two newest archived zips (an ordinary refresh pair), read as of today;
 *   pair=<base>,<new>[,YYYYMMDD]  CIV-5804 rerun: the archived files the live data was built from (lastRawArchiveKey, from
 *                     config/agencies history), <new> an archive key or "current" (the feed URL today); read as of the
 *                     date given, else today.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { r2GetArchiveBuffer, r2ListArchiveObjects, rawFeedDigest, type R2ObjectInfo } from '../../../pipeline/r2';
import { downloadFeedBuffer } from '../../../pipeline/downloadFeed';

const [outArg, jarArg, ...specs] = process.argv.slice(2);
if (!outArg || !jarArg || specs.length === 0) throw new Error('Usage: diagnostic-study.ts <out-dir> <validator.jar|-> <kind>:<slug>:<check|->:<source> ...');
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const rows: string[] = [];
const say = (s: string) => { rows.push(s); console.log(s); };
const todayYmd = new Date().toISOString().slice(0, 10).replaceAll('-', '');
const dayOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10).replaceAll('-', '') : '');

/** Archived zips, newest upload first, one per distinct file (the key ends in the zip's digest). */
async function archived(slug: string): Promise<R2ObjectInfo[]> {
  const objs = (await r2ListArchiveObjects(`gtfs/archive/${slug}/`)).filter(o => o.key.endsWith('.zip') && o.lastModified);
  objs.sort((a, b) => b.lastModified!.getTime() - a.lastModified!.getTime());
  const seen = new Set<string>();
  return objs.filter(o => { const d = o.key.replace(/\.zip$/, '').slice(-16); if (seen.has(d)) return false; seen.add(d); return true; });
}

async function fetchArchived(o: R2ObjectInfo): Promise<Buffer> {
  const b = await r2GetArchiveBuffer(o.key);
  if (!b) throw new Error(`archive object vanished: ${o.key}`);
  return b;
}

function validate(zip: string, dir: string): { notices: Record<string, number>; seconds: number } | null {
  if (jarArg === '-') return null;
  const started = Date.now();
  const r = spawnSync('java', ['-Xmx6g', '-jar', jarArg, '-i', zip, '-o', dir], { encoding: 'utf8', timeout: 30 * 60_000 });
  const report = resolve(dir, 'report.json');
  if (r.status !== 0 || !existsSync(report)) return { notices: { 'validator-did-not-finish': 1 }, seconds: Math.round((Date.now() - started) / 1000) };
  const parsed = JSON.parse(readFileSync(report, 'utf8')) as { notices?: Array<{ code: string; severity: string; totalNotices: number }> };
  const notices: Record<string, number> = {};
  for (const n of parsed.notices ?? []) notices[`${n.severity}:${n.code}`] = n.totalNotices;
  return { notices, seconds: Math.round((Date.now() - started) / 1000) };
}

say('kind | slug | expected | source | as of | new MB | diagnostic checks (count) | expected caught | diagnostic s | validator errors | validator warnings | validator codes | validator s');
for (const spec of specs) {
  const [kind, slug, expected, source] = spec.split(':');
  const dir = resolve(out, slug);
  mkdirSync(dir, { recursive: true });
  try {
    const zips = await archived(slug);
    let next: Buffer; let base: Buffer | null; let asOf: string;
    if (source.startsWith('archive@')) {
      asOf = source.slice('archive@'.length);
      const i = zips.findIndex(o => dayOf(o.lastModified) <= asOf);
      if (i < 0) throw new Error(`no archived zip on or before ${asOf}`);
      next = await fetchArchived(zips[i]);
      base = zips[i + 1] ? await fetchArchived(zips[i + 1]) : null;
    } else if (source === 'current') {
      asOf = todayYmd;
      const config = JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { feedUrl?: string };
      if (!config.feedUrl) throw new Error('no feedUrl');
      next = await downloadFeedBuffer(config.feedUrl);
      // Against the newest archived file that differs from today's (today's may itself be archived if it went out).
      const other = zips.find(o => !o.key.includes(rawFeedDigest(next)));
      base = other ? await fetchArchived(other) : null;
    } else if (source.startsWith('pair=')) {
      const [baseKey, newKey, date] = source.slice('pair='.length).split(',');
      asOf = date || todayYmd;
      const byKey = async (key: string) => {
        const b = await r2GetArchiveBuffer(`gtfs/archive/${slug}/${key}.zip`);
        if (!b) throw new Error(`no archived file ${key}`);
        return b;
      };
      if (newKey === 'current') {
        const config = JSON.parse(readFileSync(resolve('config/agencies', `${slug}.json`), 'utf8')) as { feedUrl?: string };
        if (!config.feedUrl) throw new Error('no feedUrl');
        next = await downloadFeedBuffer(config.feedUrl);
      } else {
        next = await byKey(newKey);
      }
      base = await byKey(baseKey);
    } else {
      asOf = todayYmd;
      if (zips.length < 2) throw new Error('fewer than two archived zips');
      next = await fetchArchived(zips[0]);
      base = await fetchArchived(zips[1]);
    }
    const newZip = resolve(dir, 'new.zip');
    writeFileSync(newZip, next);
    const args = ['tsx', 'pipeline/gtfs-diagnostic.ts', newZip, '--slug', slug, '--today', asOf, '--json', resolve(dir, 'report.json')];
    if (base) { writeFileSync(resolve(dir, 'baseline.zip'), base); args.push('--baseline', resolve(dir, 'baseline.zip')); }
    const run = spawnSync('npx', args, { encoding: 'utf8', timeout: 60 * 60_000, maxBuffer: 64 * 1024 * 1024 });
    let checks = 'diagnostic did not finish'; let caught = '-'; let dSeconds = '-';
    if (run.status === 0 && existsSync(resolve(dir, 'report.json'))) {
      const report = JSON.parse(readFileSync(resolve(dir, 'report.json'), 'utf8')) as { counts: Record<string, number>; seconds: number };
      checks = Object.entries(report.counts).map(([k, v]) => `${k} (${v})`).join(', ') || 'none';
      caught = expected === '-' ? '-' : report.counts[expected] ? 'yes' : 'no';
      dSeconds = String(report.seconds);
    } else {
      console.error(`${slug}: ${(run.stderr ?? '').split('\n').filter(Boolean).slice(-3).join(' / ')}`);
    }
    const v = validate(newZip, resolve(dir, 'validator'));
    const sum = (sev: string) => v ? Object.entries(v.notices).filter(([k]) => k.startsWith(`${sev}:`)).reduce((n, [, c]) => n + c, 0) : '-';
    const codes = v ? Object.keys(v.notices).map(k => k.split(':')[1]).join(', ') || 'none' : '-';
    say([kind, slug, expected, `${source}${base ? '' : ' (no baseline)'}`, asOf, (statSync(newZip).size / 1e6).toFixed(1), checks, caught, dSeconds, sum('ERROR'), sum('WARNING'), codes, v ? v.seconds : '-'].join(' | '));
  } catch (err) {
    say([kind, slug, expected, source, '-', '-', `not run: ${err instanceof Error ? err.message : err}`, '-', '-', '-', '-', '-', '-'].join(' | '));
  }
}
writeFileSync(resolve(out, 'diagnostic-summary.txt'), rows.join('\n') + '\n');
