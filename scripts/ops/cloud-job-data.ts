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
import { createReadStream, createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import '../../pipeline/loadEnv.js';
import { getR2Client, publicBucketName, r2ListObjects, withR2Retries } from '../../pipeline/r2.js';
import { jobReadsText, keptPart, packPart, publicDataAnswer, publicDataKey } from './cloudJobData.js';
import { type Part, releaseCopy, releaseFolderOf, SHARED_FILES } from './releaseCopy.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Usage: cloud-job-data.ts <port> [folder]'); process.exit(2); }
const client = getR2Client(), bucket = publicBucketName(), run = promisify(execFile);
let problems = 0, reads = 0, lists = 0; // each one R2 bills, a retry or a missing file included
const get = (key: string, range?: string) => withR2Retries(() => { reads++; return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range })); });

/** Earlier jobs' files: this repo's own job runs only, never a fork's. */
async function parts(): Promise<Part[]> {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !process.env.GH_TOKEN) return [];
  interface Artifact { name: string; expired: boolean; created_at: string; workflow_run: { id: number; head_branch: string; repository_id: number; head_repository_id: number } }
  const { stdout } = await run('gh', ['api', `repos/${repo}/actions/artifacts?name=${SHARED_FILES}&per_page=100`], { maxBuffer: 1e8 });
  return (JSON.parse(stdout) as { artifacts: Artifact[] }).artifacts
    .filter(a => a.name === SHARED_FILES && !a.expired && a.workflow_run.head_repository_id === a.workflow_run.repository_id && a.workflow_run.head_branch?.startsWith('wcheck/job-'))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(a => ({
      async load(into) {
        const got = mkdtempSync(join(tmpdir(), 'release-part-'));
        try {
          await run('gh', ['run', 'download', String(a.workflow_run.id), '-R', repo, '-n', SHARED_FILES, '-D', got]);
          await run('tar', ['-xf', join(got, 'release-files.tar.zst'), '-C', into]);
        } finally { rmSync(got, { recursive: true, force: true }); }
      },
    }));
}

const copy = releaseCopy({
  dir: process.argv[3] ?? mkdtempSync(join(tmpdir(), 'cloud-job-files-')),
  parts,
  warn(text) { problems++; console.error(text); },
  async list(folder) {
    const found = await r2ListObjects(`${folder}/`);
    lists += Math.max(1, Math.ceil(found.length / 1000)); // R2 lists 1,000 at a time
    return new Map(found.flatMap(f => (f.etag ? [[f.key, f.etag] as const] : [])));
  },
  async written(key) {
    try { return String((await withR2Retries(() => { reads++; return client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); })).LastModified?.getTime()); }
    catch (error) { if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null; throw error; }
  },
  async download(key, to) {
    const { Body, ...object } = await get(key);
    await pipeline(Body as Readable, createWriteStream(to));
    return object;
  },
});

createServer(async (req, res) => {
  const key = publicDataKey(req.method, req.url);
  if (key === null) { res.writeHead(req.url === '/' ? 200 : 405).end(req.url === '/' ? jobReadsText(reads, copy.answered(), lists, problems) : undefined); return; }
  try {
    const part = packPart(key, req.headers.range);
    if (part || (req.method === 'GET' && !req.headers.range && releaseFolderOf(key))) {
      const whole = await copy.file(key), kept = part && keptPart(whole, part);
      if (part && !kept) { res.writeHead(416, { 'access-control-allow-origin': '*' }).end(); return; }
      const { status, headers } = kept ? kept.answer : publicDataAnswer({ ...whole, ContentLength: whole.size });
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || whole.size === 0) { res.end(); return; }
      createReadStream(whole.file, kept ? { start: part.from, end: kept.to } : {}).on('error', error => res.destroy(error)).pipe(res);
      return;
    }
    const object = await get(key, req.headers.range);
    const { status, headers } = publicDataAnswer(object);
    res.writeHead(status, headers);
    const body = object.Body as Readable;
    if (req.method === 'HEAD') { body.destroy(); res.end(); return; }
    body.on('error', error => res.destroy(error)).pipe(res);
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode ?? 502;
    if (status !== 404) console.error(`${key}: ${String(error)}`);
    res.writeHead(status, { 'access-control-allow-origin': '*' }).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`public data on 127.0.0.1:${port}`));
