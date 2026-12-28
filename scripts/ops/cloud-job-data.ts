#!/usr/bin/env npx tsx
/**
 * CIV-6880: the public data for a cloud job (cloud-job.sh). Cloudflare challenges GitHub's runners on data.transitatlas.fyi
 * (HTTP 403, CIV-3971), so this serves the same public bucket on this runner alone, read through the R2 API with the read-only
 * keys. It runs in its own step, so the job's own environment has no keys. cloud-job-fetch.mjs sends a script's reads here.
 * CIV-7608: a part of a pack file is answered from a copy of the whole pack, downloaded once.
 * CIV-7613: a release's files are kept in <folder>, and those an earlier job kept are used while R2 still has the same ones.
 * CIV-6370: `/` answers how many reads it has made, counts only (public logs); the workflow prints it after the job.
 *
 *   npx tsx scripts/ops/cloud-job-data.ts <port> [folder]
 */
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, statfsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import '../../pipeline/loadEnv.js';
import { getR2Client, publicBucketName, r2ListObjects, withR2Retries } from '../../pipeline/r2.js';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../shared/rules/paths.js';
import { jobReadsText, keptPart, packPart, publicDataAnswer, publicDataKey } from './cloudJobData.js';
import { isDiskError, type Part, ReleaseChanged, releaseCopy, releaseFolderOf, SHARED_FILES, statusOf, why } from './releaseCopy.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Usage: cloud-job-data.ts <port> [folder]'); process.exit(2); }
const client = getR2Client(), bucket = publicBucketName(), run = promisify(execFile);
let reads = 0, lists = 0; // each one R2 bills, a retry or a missing file included
const getOnce = (key: string, range?: string) => { reads++; return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range })); };
const get = (key: string, range?: string) => withR2Retries(() => getOnce(key, range));
/** The reads the job was refused, each file with why: said with the counts, since this server's own log isn't kept. */
const failed: Array<[key: string, why: string]> = [];

/** The longest one step of fetching an earlier job's files may take; reads don't wait for it (releaseCopy's WAIT_MS). */
const LOAD_MS = 5 * 60_000;

interface Artifact { name: string; size_in_bytes: number; expired: boolean; created_at: string; workflow_run: { id: number; head_branch: string; repository_id: number; head_repository_id: number } }
const repo = process.env.GH_TOKEN ? process.env.GITHUB_REPOSITORY : undefined;
/** What earlier jobs left under a name, newest first: this repo's own job runs only, never a fork's. */
async function leftBefore(name: string, timeout: number): Promise<Artifact[]> {
  if (!repo) return [];
  const { stdout } = await run('gh', ['api', `repos/${repo}/actions/artifacts?name=${name}&per_page=100`], { maxBuffer: 1e8, timeout });
  return (JSON.parse(stdout) as { artifacts: Artifact[] }).artifacts
    .filter(a => a.name === name && !a.expired && a.workflow_run.head_repository_id === a.workflow_run.repository_id && a.workflow_run.head_branch?.startsWith('wcheck/job-'))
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
const parts = async (): Promise<Part[]> => (await leftBefore(SHARED_FILES, 60_000)).map(a => ({
  size: a.size_in_bytes,
  load: into => withLeft(a, LOAD_MS, async got => { await run('tar', ['-xf', join(got, 'release-files.tar.zst'), '-C', into], { timeout: LOAD_MS }); }),
}));
/** The longest each step of fetching a kept list may take: past it, asking R2 for the list is quicker. */
const LIST_MS = 10_000;
async function kept(name: string): Promise<string | null> {
  const [newest] = await leftBefore(name, LIST_MS);
  return newest ? withLeft(newest, LIST_MS, got => readFileSync(join(got, `${name}.json`), 'utf8')) : null;
}

const dir = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'cloud-job-files-'));
mkdirSync(dir, { recursive: true });
const copy = releaseCopy({
  dir,
  parts,
  kept,
  async live() { return releaseMcpPrefix((JSON.parse(await ((await get(RELEASE_POINTER_KEY)).Body as { transformToString(): Promise<string> }).transformToString()) as { releaseId: string }).releaseId); },
  room() { const { bavail, bsize } = statfsSync(dir); return bavail * bsize; },
  async list(folder) {
    const found = await r2ListObjects(`${folder}/`);
    lists += Math.max(1, Math.ceil(found.length / 1000)); // R2 lists 1,000 at a time
    return new Map(found.flatMap(f => (f.etag ? [[f.key, { etag: f.etag, written: f.lastModified?.getTime() ?? 0 }] as const] : [])));
  },
  async written(key) {
    try { return String((await withR2Retries(() => { reads++; return client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); })).LastModified?.getTime()); }
    catch (error) { if (statusOf(error) === 404) return null; throw error; }
  },
  async download(key, to) {
    const { Body, ...object } = await getOnce(key); // releaseCopy tries again, for the request and the body alike
    await pipeline(Body as Readable, createWriteStream(to));
    return object;
  },
});

const unlessDisk = (error: unknown): null => { if (isDiskError(error)) return null; throw error; };

createServer(async (req, res) => {
  const key = publicDataKey(req.method, req.url);
  if (key === null) { res.writeHead(req.url === '/' ? 200 : 405).end(req.url === '/' ? jobReadsText(reads, lists, copy.counts(), failed) : undefined); return; }
  try {
    const part = packPart(key, req.headers.range);
    // Null when the disk can't take it: the answer is then streamed from R2, as for any other file.
    const whole = part || (req.method === 'GET' && !req.headers.range && releaseFolderOf(key)) ? await copy.file(key).catch(unlessDisk) : null;
    if (whole) {
      const kept = part && keptPart(whole, part);
      if (part && !kept) { res.writeHead(416, { 'access-control-allow-origin': '*' }).end(); return; }
      const { status, headers } = kept ? kept.answer : publicDataAnswer({ ...whole, ContentLength: whole.size });
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || whole.size === 0) { res.end(); return; }
      createReadStream(whole.file, kept ? { start: part.from, end: kept.to } : {}).on('error', error => res.destroy(error)).pipe(res);
      return;
    }
    const object = await get(key, req.headers.range);
    if (req.method === 'GET') await copy.saw(key, object.ETag).catch(error => { (object.Body as Readable).destroy(); throw error; });
    const { status, headers } = publicDataAnswer(object);
    res.writeHead(status, headers);
    const body = object.Body as Readable;
    if (req.method === 'HEAD') { body.destroy(); res.end(); return; }
    body.on('error', error => res.destroy(error)).pipe(res);
  } catch (error) {
    const status = statusOf(error) ?? (error instanceof ReleaseChanged ? 409 : 502);
    if (status !== 404) console.error(`${key}: ${String(error)}`);
    if (status !== 404 && status !== 409) failed.push([key.replace(/[^\w./%-]/g, '').slice(0, 150), why(error)]);
    res.writeHead(status, { 'access-control-allow-origin': '*' }).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`public data on 127.0.0.1:${port}`));
