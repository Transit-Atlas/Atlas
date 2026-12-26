#!/usr/bin/env npx tsx
/**
 * CIV-6880: the public data for a cloud job (cloud-job.sh). Cloudflare challenges GitHub's runners on data.transitatlas.fyi
 * (HTTP 403, CIV-3971), so this serves the same public bucket on this runner alone, read through the R2 API with the read-only
 * keys. It runs in its own step, so the job's own environment has no keys. cloud-job-fetch.mjs sends a script's reads here.
 * CIV-6370: `/` answers how many reads it has made, a count only (public logs); the workflow prints it after the job.
 *
 *   npx tsx scripts/ops/cloud-job-data.ts <port>
 */
import { createServer } from 'node:http';
import type { Readable } from 'node:stream';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import '../../pipeline/loadEnv.js';
import { getR2Client, publicBucketName, withR2Retries } from '../../pipeline/r2.js';
import { jobReadsText, publicDataAnswer, publicDataKey } from './cloudJobData.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Usage: cloud-job-data.ts <port>'); process.exit(2); }
const client = getR2Client(), bucket = publicBucketName();
let reads = 0; // each one R2 bills, a retry or a missing file included
createServer(async (req, res) => {
  const key = publicDataKey(req.method, req.url);
  if (key === null) { res.writeHead(req.url === '/' ? 200 : 405).end(req.url === '/' ? jobReadsText(reads) : undefined); return; }
  try {
    const object = await withR2Retries(() => { reads++; return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: req.headers.range })); });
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
