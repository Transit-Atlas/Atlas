#!/usr/bin/env npx tsx
/**
 * CIV-7571: the street background for a cloud job's map pages (cloud-job.sh's serve= line). The dev server sends
 * /api/carto-tiles to the local API server, which a cloud job doesn't have, so its pictures had no streets. This answers that
 * one address on the same port, in a step of its own like cloud-job-data.ts, so the job's own environment has no key.
 * GET / says "ok", or why the pictures will have no streets, which cloud-job.sh puts at the end of the job's output.
 *
 *   npx tsx scripts/ops/cloud-job-tiles.ts <port>
 */
import { createServer } from 'node:http';
import { handleCartoTiles } from '../../local-api/carto-tiles.js';
import { missingStreets } from './cloudJobTiles.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Usage: cloud-job-tiles.ts <port>'); process.exit(2); }
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  if (url.pathname === '/') { res.end(await missingStreets(handleCartoTiles) ?? 'ok'); return; }
  if (url.pathname !== '/api/carto-tiles') { res.writeHead(404).end(); return; }
  try {
    const answer = await handleCartoTiles(new Request(url, { method: req.method }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  } catch {
    // Never the error itself: fetch's message can hold the address, and the address holds the key.
    res.writeHead(502).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`street background on 127.0.0.1:${port}`));
