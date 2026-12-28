// CIV-7773: a dry run's reads of the live release's agency files go to the runner's own copy, and to storage whenever that can't answer.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let keptReleaseText: typeof import('../keptReleaseReads').keptReleaseText;
beforeEach(async () => { vi.resetModules(); ({ keptReleaseText } = await import('../keptReleaseReads')); }); // its count of failures starts at none

const KEY = 'atlas/releases/release-a1/agencies/ttc-stops.json', servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); vi.restoreAllMocks(); });

async function copy(answers: Record<string, [status: number, body: string]>) {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url!.slice(1));
    const [status, body] = answers[req.url!.slice(1)] ?? [404, ''];
    res.writeHead(status).end(body);
  });
  servers.push(server);
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  return { asked, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe("a dry run's kept release files (CIV-7773)", () => {
  it('gives a release agency file from the copy', async () => {
    const { address } = await copy({ [KEY]: [200, '{"stops":"é"}'] });
    expect(await keptReleaseText(KEY, address)).toBe('{"stops":"é"}');
  });

  it('never asks the copy for the live pointer, a staged file or a file rewritten under its name', async () => {
    const { address, asked } = await copy({});
    for (const key of ['atlas/release.json', 'atlas/ttc.json', 'atlas/ttc-timetable.json', 'atlas/runs/1/ttc.json', 'atlas/releases/release-a1/manifest.json', 'atlas/releases/release-a1/mcp/manifest.json', 'atlas/history-config.json'])
      expect(await keptReleaseText(key, address), key).toBeNull();
    expect(asked).toEqual([]);
  });

  it('leaves it to storage when the copy has no such file, is refused, or is gone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { address } = await copy({ [KEY]: [502, 'broken'] });
    expect(await keptReleaseText('atlas/releases/release-a1/agencies/none.json', address)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(await keptReleaseText(KEY, address)).toBeNull();
    expect(await keptReleaseText(KEY, 'http://127.0.0.1:1')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stops asking a copy that fails three times in a row, and keeps asking one that fails now and then', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = KEY.replace('ttc', 'bad'), { address, asked } = await copy({ [KEY]: [200, '{}'], [bad]: [502, ''] });
    for (const key of [bad, bad, KEY, bad, bad, KEY]) await keptReleaseText(key, address);
    expect(asked).toHaveLength(6);
    for (let n = 0; n < 6; n++) await keptReleaseText(bad, address);
    expect(asked).toHaveLength(9);
    expect(await keptReleaseText(KEY, address)).toBeNull();
  });

  it('is off without an address', async () => { expect(await keptReleaseText(KEY, undefined)).toBeNull(); });

  it('is set in the dry-run job alone, never where a release is published', () => {
    const text = readFileSync('.github/workflows/rebuild-release.yml', 'utf8'), publish = text.indexOf('\n  publish:');
    expect(text.slice(0, publish)).toContain('ATLAS_KEPT_RELEASE: http://127.0.0.1:47880');
    expect(text.slice(publish)).not.toContain('ATLAS_KEPT_RELEASE');
    expect(readFileSync('.github/workflows/refresh-feeds.yml', 'utf8')).not.toContain('ATLAS_KEPT_RELEASE');
  });
});
