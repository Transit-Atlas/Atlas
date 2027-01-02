#!/usr/bin/env npx tsx
/**
 * CIV-6880: the public data for a cloud job (cloud-job.sh). Cloudflare challenges GitHub's runners on data.transitatlas.fyi
 * (HTTP 403, CIV-3971), so this serves the same public bucket on this runner alone, read through the R2 API with the read-only
 * keys. It runs in its own step, so the job's own environment has no keys. cloud-job-fetch.mjs sends a script's reads here.
 * CIV-7608: a part of a pack file is answered from a copy of the whole pack, downloaded once.
 * CIV-7613: a release's files are kept in <folder>, and those an earlier job kept are used while R2 still has the same ones.
 * CIV-7761: public agencies' timetables are kept the same way, and a map tile file read in many parts is downloaded once.
 * CIV-6370: `/` answers how many reads it has made, counts and kinds only (public logs); the workflow prints it after the job.
 * CIV-7913: a small file asked for again within five minutes is answered from memory (askedAgain.ts).
 * CIV-8076: with RELEASE_PIN=<file>, the live release is the one that file names once it is there (pinnedPointer).
 *
 *   npx tsx scripts/ops/cloud-job-data.ts <port> [folder]
 */
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import '../../pipeline/loadEnv.js';
import { getR2Client, publicBucketName, r2ListObjects, withR2Retries } from '../../pipeline/r2.js';
import { kindOf } from '../../shared/count-reads.mjs';
import type { AgencyFilePointer } from '../../shared/agencyReuse.js';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../shared/rules/paths.js';
import { askedAgain, BrokeOff, wantsNewest } from './askedAgain.js';
import { jobReadsText, keptPart, packPart, pinnedPointer, plainRange, publicDataAnswer, publicDataKey, publicName } from './cloudJobData.js';
import { DRY_RUN_FILES, isDiskError, type Part, ReleaseChanged, releaseCopy, SHARED_FILES, SHARED_TIMETABLES, statusOf, type Listed, TIMETABLES, upToWhole, why } from './releaseCopy.js';
import { publicTimetableSlugs } from './publicTimetables.js';
import { isTileFile, tileFiles } from './tileFiles.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Usage: cloud-job-data.ts <port> [folder]'); process.exit(2); }
const client = getR2Client(), bucket = publicBucketName(), run = promisify(execFile);
let reads = 0, lists = 0; // each one R2 bills, a retry or a missing file included
const kinds: Record<string, number> = {}, again = askedAgain();
const count = (key: string) => { reads++; kinds[kindOf(key)] = (kinds[kindOf(key)] ?? 0) + 1; };
const getOnce = (key: string, range?: string) => { count(key); return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range })); };
const get = (key: string, range?: string) => withR2Retries(() => getOnce(key, range));
/** The reads the job never got, each file with why: said with the counts, since this server's own log isn't kept. CIV-8120: one that works later comes off. */
const failed = new Map<string, [key: string, why: string]>();
const lose = (key: string, range: string | undefined, error: unknown) => failed.set(`${key} ${range ?? ''}`, [publicName(key, publicSlugs), typeof error === 'string' ? error : why(error)]);

/** The longest one step of fetching an earlier job's files may take; reads don't wait for it (releaseCopy's WAIT_MS). */
const LOAD_MS = 5 * 60_000;

interface Artifact { name: string; size_in_bytes: number; expired: boolean; created_at: string; workflow_run: { id: number; head_branch: string; repository_id: number; head_repository_id: number } }
const repo = process.env.GH_TOKEN ? process.env.GITHUB_REPOSITORY : undefined;
/** CIV-7773: dry runs keep the few files they read under a name of their own, so they fetch no other job's. */
const dryRun = process.env.KEPT_FILES_NAME, filesName = dryRun || SHARED_FILES;
/** What earlier jobs left under a name, newest first: this repo's own cloud jobs and dry runs only (one started from main included), never a fork's. */
async function leftBefore(name: string, timeout: number): Promise<Artifact[]> {
  if (!repo) return [];
  const { stdout } = await run('gh', ['api', `repos/${repo}/actions/artifacts?name=${name}&per_page=100`], { maxBuffer: 1e8, timeout });
  return (JSON.parse(stdout) as { artifacts: Artifact[] }).artifacts
    .filter(a => a.name === name && !a.expired && a.workflow_run.head_repository_id === a.workflow_run.repository_id && /^(wcheck\/job-|dryrun\/|main$)/.test(a.workflow_run.head_branch ?? ''))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
/** Downloads one of them and gives its folder to `use`. */
async function withLeft<T>(a: Artifact, timeout: number, use: (folder: string) => T | Promise<T>): Promise<T> {
  const got = mkdtempSync(join(tmpdir(), 'release-part-'));
  try {
    await run('gh', ['run', 'download', String(a.workflow_run.id), '-R', repo!, '-n', a.name, '-D', got], { timeout });
    return await use(got);
  } finally { rmSync(got, { recursive: true, force: true }); }
}
async function parts(name: string): Promise<Part[]> {
  const dryRuns = name === DRY_RUN_FILES;
  if (dryRuns && dryRun) return []; // it asks for its own kind under SHARED_FILES
  const left = await leftBefore(name === SHARED_FILES ? filesName : name, 60_000);
  if (!left.length && !dryRuns) throw Object.assign(new Error(), { name: 'NoneKept' }); // so the job's last line says there was no copy
  const all = left.map(a => ({
    size: a.size_in_bytes,
    load: into => withLeft(a, LOAD_MS, async got => { await run('tar', ['-xf', join(got, name === SHARED_TIMETABLES ? 'timetable-files.tar.zst' : 'release-files.tar.zst'), '-C', into], { timeout: LOAD_MS }); }),
  }));
  return dryRuns || dryRun ? upToWhole(all) : all;
}
/** The longest each step of fetching a kept list may take: past it, asking R2 for the list is quicker. */
const LIST_MS = 10_000;
/**
 * CIV-7818: a live release's agency files are in several releases' folders, and a job can leave only one or two lists by name. So a
 * dry run leaves every list it used together, and this takes them from the newest such set. One used again is left again.
 */
let bundle: Promise<string | null> | undefined;
async function bundledList(file: string): Promise<string | null> {
  bundle ??= (async () => {
    const [newest] = await leftBefore(`${filesName}-lists`, LIST_MS);
    if (!newest) return null;
    const into = mkdtempSync(join(tmpdir(), 'release-lists-'));
    await run('gh', ['run', 'download', String(newest.workflow_run.id), '-R', repo!, '-n', newest.name, '-D', into], { timeout: LIST_MS });
    return into;
  })().catch(() => null); // each list is then looked for by its own name, and asked of R2 if there is none
  const from = await bundle;
  if (!from || !existsSync(join(from, file))) return null;
  const text = readFileSync(join(from, file), 'utf8');
  writeFileSync(join(dir, 'lists', file), text);
  return text;
}
async function kept(name: string): Promise<string | null> {
  const bundled = dryRun ? await bundledList(`${name}.json`) : null;
  if (bundled !== null) return bundled;
  const [newest] = await leftBefore(name, LIST_MS);
  return newest ? withLeft(newest, LIST_MS, got => readFileSync(join(got, `${name}.json`), 'utf8')) : null;
}

const dir = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'cloud-job-files-'));
mkdirSync(dir, { recursive: true });
const room = () => { const { bavail, bsize } = statfsSync(dir); return bavail * bsize; };
const head = (key: string) => withR2Retries(() => { count(key); return client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); });
async function download(key: string, to: string) {
  const { Body, ...object } = await getOnce(key); // releaseCopy tries again, for the request and the body alike
  await pipeline(Body as Readable, createWriteStream(to));
  return object;
}
/** The files directly under atlas/, and nothing in its folders: about ten requests. */
async function listTop(): Promise<Map<string, Listed>> {
  const found = new Map<string, Listed>();
  let token: string | undefined;
  do {
    const page = await withR2Retries(() => { lists++; return client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${TIMETABLES}/`, Delimiter: '/', ContinuationToken: token })); });
    for (const f of page.Contents ?? []) if (f.Key && f.ETag) found.set(f.Key, { etag: f.ETag.replace(/"/g, ''), written: f.LastModified?.getTime() ?? 0 });
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return found;
}
const tiles = tileFiles({ dir: join(dir, 'tiles'), download, size: head, room });
const publicSlugs = publicTimetableSlugs(bucket);
const livePointer = async () => JSON.parse(await ((await get(RELEASE_POINTER_KEY)).Body as { transformToString(): Promise<string> }).transformToString()) as AgencyFilePointer;
const copy = releaseCopy({
  dir,
  publicSlugs,
  parts,
  kept,
  // A dry run runs for an hour or more and reads every agency: it waits for the copy from its first read.
  ...(dryRun ? { listAfter: 0, waitMs: 90_000, waitAllMs: 180_000, carry: true, pointer: livePointer } : {}),
  live: async () => releaseMcpPrefix((await livePointer()).releaseId),
  room,
  async list(folder) {
    if (folder === TIMETABLES) return listTop();
    const found = await r2ListObjects(`${folder}/`);
    lists += Math.max(1, Math.ceil(found.length / 1000)); // R2 lists 1,000 at a time
    return new Map(found.flatMap(f => (f.etag ? [[f.key, { etag: f.etag, written: f.lastModified?.getTime() ?? 0 }] as const] : [])));
  },
  async written(key) {
    try { return String((await head(key)).LastModified?.getTime()); }
    catch (error) { if (statusOf(error) === 404) return null; throw error; }
  },
  download,
});

const unlessDisk = (error: unknown): null => { if (isDiskError(error)) return null; throw error; };

createServer(async (req, res) => {
  // CIV-8120: the reads a script lost on the way here (cloud-job-fetch.mjs), one a line, so they are named as this server names its own.
  if (req.method === 'POST' && req.url === '/lost') {
    for (const key of Buffer.concat(await req.toArray() as Buffer[]).toString().split('\n').filter(Boolean)) lose(key, undefined, 'the connection dropped');
    res.writeHead(204).end();
    return;
  }
  const key = publicDataKey(req.method, req.url);
  if (key === null) { res.writeHead(req.url === '/' ? 200 : 405).end(req.url === '/' ? jobReadsText(reads, lists, copy.counts(), [...failed.values()], tiles.counts(), { kinds, again: again.answered() }) : undefined); return; }
  const pinned = pinnedPointer(process.env.RELEASE_PIN, key, req.url);
  if (pinned) {
    const { status, headers } = publicDataAnswer({ ContentLength: pinned.length, ContentType: 'application/json' });
    res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : pinned);
    return;
  }
  const range = req.headers.range, broke = (error: unknown) => { lose(key, range, error); res.destroy(error as Error); };
  res.on('finish', () => { if (res.statusCode < 400) failed.delete(`${key} ${range ?? ''}`); });
  try {
    const tilePart = req.method === 'GET' && isTileFile(key) ? plainRange(req.headers.range) : null, part = tilePart ?? packPart(key, req.headers.range);
    // Null when the disk can't take it: the answer is then streamed from R2, as for any other file.
    const whole = tilePart ? tiles.file(key) : part || (req.method === 'GET' && !req.headers.range && copy.keeps(key)) ? await copy.file(key).catch(unlessDisk) : null;
    if (whole) {
      const kept = part && keptPart(whole, part);
      if (part && !kept) { res.writeHead(416, { 'access-control-allow-origin': '*' }).end(); return; }
      const { status, headers } = kept ? kept.answer : publicDataAnswer({ ...whole, ContentLength: whole.size });
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || whole.size === 0) { res.end(); return; }
      createReadStream(whole.file, kept ? { start: part.from, end: kept.to } : {}).on('error', broke).pipe(res);
      return;
    }
    if (req.method === 'GET' && !req.headers.range && !copy.keeps(key)) {
      const got = await again.file(key, () => get(key), async object => Buffer.concat((await (object.Body as Readable).toArray() as Array<Buffer | string>).map(part => Buffer.from(part as string))), wantsNewest(req.url, req.headers));
      if ('body' in got) {
        const { status, headers } = publicDataAnswer(got.object);
        res.writeHead(status, headers).end(got.body);
        return;
      }
      const { status, headers } = publicDataAnswer(got);
      res.writeHead(status, headers);
      (got.Body as Readable).on('error', broke).pipe(res);
      return;
    }
    const object = await get(key, req.headers.range);
    if (req.method === 'GET') await copy.saw(key, object.ETag).catch(error => { (object.Body as Readable).destroy(); throw error; });
    const { status, headers } = publicDataAnswer(object);
    res.writeHead(status, headers);
    const body = object.Body as Readable;
    if (req.method === 'HEAD') { body.destroy(); res.end(); return; }
    body.on('error', broke).pipe(res);
  } catch (error) {
    if (error instanceof BrokeOff) { lose(key, range, error); res.destroy(); return; }
    const status = statusOf(error) ?? (error instanceof ReleaseChanged ? 409 : 502);
    if (status !== 404) console.error(`${key}: ${String(error)}`);
    if (status !== 404 && status !== 409) lose(key, range, error);
    res.writeHead(status, { 'access-control-allow-origin': '*' }).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`public data on 127.0.0.1:${port}`));
