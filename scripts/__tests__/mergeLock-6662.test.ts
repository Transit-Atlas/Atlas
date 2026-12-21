import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// CIV-6662: after a crash, only one of several runs starting together may take merge-ready's lock.
const LIB = resolve('scripts/ops/merge-lock.sh');
let dir: string;
let lock: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'merge-lock-')); lock = join(dir, 'lock'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A pid no process has: a child that has already exited. */
const deadPid = () => String(spawnSync('true').pid);
const heldBy = (pid: string) => { mkdirSync(lock); writeFileSync(join(lock, 'pid'), pid); };
const TAKE = '. "$LIB"; if take_merge_lock "$LOCK"; then echo "got $$"; sleep 1; else echo refused; fi';
const env = () => ({ ...process.env, LIB, LOCK: lock, PATH: `${join(dir, 'bin')}:${process.env.PATH}` });
const take = () => new Promise<string>(done => {
  const p = spawn('bash', ['-c', TAKE], { env: env() });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.on('close', () => done(out.trim()));
});

describe("merge-ready's lock (CIV-6662)", () => {
  it('is taken when free, with the run named', async () => {
    expect(await take()).toMatch(/^got \d+$/);
    expect(existsSync(join(lock, 'pid'))).toBe(true);
  });
  it('is refused while its run is alive, and left as it was', async () => {
    heldBy(String(process.pid));
    expect(await take()).toBe('refused');
    expect(readFileSync(join(lock, 'pid'), 'utf8')).toBe(String(process.pid));
  });
  it('goes to exactly one of several runs that all find a dead one', { timeout: 60_000 }, async () => {
    // A slow, uneven rm keeps the runs inside the clearing step at the same time.
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin/rm'), '#!/bin/bash\nsleep 0.$((RANDOM % 4))\nexec /bin/rm "$@"\n');
    chmodSync(join(dir, 'bin/rm'), 0o755);
    for (let round = 0; round < 3; round++) {
      rmSync(lock, { recursive: true, force: true });
      heldBy(deadPid());
      const got = (await Promise.all(Array.from({ length: 6 }, take))).filter(o => o.startsWith('got'));
      expect(got).toHaveLength(1);
      expect(readFileSync(join(lock, 'pid'), 'utf8').trim()).toBe(got[0].slice(4));
    }
  });
});
