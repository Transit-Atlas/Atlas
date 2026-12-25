import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getR2Client, r2Get, r2PutFile } from '../r2.js';

/** CIV-7162: one request R2 never answered held a feed refresh for 73 minutes. A local server stands in for R2 here. */
type Answer = (res: ServerResponse, nth: number) => void;
let server: Server;
let answer: Answer;
let asked: { method: string; path: string; length: string | undefined; body: string }[] = [];
const dir = mkdtempSync(join(tmpdir(), 'r2-hung-'));
const file = join(dir, 'a.json');

beforeAll(async () => {
  writeFileSync(file, '{"a":1}');
  server = createServer((req: IncomingMessage, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c)).on('end', () => {
      asked.push({ method: req.method!, path: req.url!.split('?')[0], length: req.headers['content-length'], body: Buffer.concat(parts).toString() });
      answer(res, asked.length);
    });
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  for (const [k, v] of Object.entries({ R2_ACCOUNT_ID: 'fake', R2_ACCESS_KEY_ID: 'fake', R2_SECRET_ACCESS_KEY: 'fake', R2_BUCKET_NAME: 'bucket', R2_PUBLIC_URL: 'https://data.example.test', ATLAS_NO_WRITE: '' })) vi.stubEnv(k, v);
  // The pipeline's own client, pointed at the local server, with its limits cut from minutes to a fraction of a second.
  const { config } = getR2Client();
  config.endpoint = async () => ({ protocol: 'http:', hostname: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/' });
});
const limits = (requestTimeout: number, socketTimeout: number) => {
  const handler = getR2Client().config.requestHandler as unknown as { updateHttpClientConfig(key: string, value: number): void };
  handler.updateHttpClientConfig('requestTimeout', requestTimeout);
  handler.updateHttpClientConfig('socketTimeout', socketTimeout);
};
afterEach(() => { asked = []; });
afterAll(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise(done => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

describe('a request R2 never answers', () => {
  it('the limits are minutes, and errors', async () => {
    const { configProvider } = getR2Client().config.requestHandler as unknown as { configProvider: Promise<object> };
    expect(await configProvider).toMatchObject({ requestTimeout: 600_000, throwOnRequestTimeout: true, socketTimeout: 120_000 });
  });

  it('an upload past the request limit is dropped and sent again, whole', async () => {
    limits(300, 60_000);
    answer = (res, nth) => { if (nth > 1) res.end(); };
    await r2PutFile('atlas/a.json', file, 'application/json');
    const whole = { method: 'PUT', path: '/bucket/atlas/a.json', length: '7', body: '{"a":1}' };
    expect(asked).toEqual([whole, whole]);
  });

  it('so is one on a connection where nothing moves', async () => {
    limits(60_000, 300);
    answer = (res, nth) => { if (nth > 1) res.end(); };
    await r2PutFile('atlas/a.json', file, 'application/json');
    expect(asked).toHaveLength(2);
  });

  it('a download that stops halfway is read again', async () => {
    limits(60_000, 300);
    answer = (res, nth) => {
      res.writeHead(200, { 'content-length': '7' });
      if (nth > 1) res.end('{"a":1}'); else res.write('{"a"');
    };
    expect(await r2Get('atlas/a.json')).toBe('{"a":1}');
    expect(asked).toHaveLength(2);
  });

  it('an answered upload is written once', async () => {
    limits(60_000, 60_000);
    answer = res => { res.end(); };
    await r2PutFile('atlas/a.json', file, 'application/json');
    expect(asked).toHaveLength(1);
  });
});
