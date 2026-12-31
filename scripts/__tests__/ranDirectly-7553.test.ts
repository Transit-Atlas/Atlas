import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Each script starts for real, from a linked folder, with no keys, no other programs to call and a fetch that ends the run
// at its first request: nothing leaves the machine. Before CIV-7553 each one ended green without asking anything.
const ASKED = 'asked the network';
const ASKED_CODE = 7;
const SCRIPTS: readonly (readonly [script: string, ...args: string[]])[] = [
  ['agency-link-check.ts', '--dry-run'],
  ['health-check.ts', '--dry-run'],
  ['schedule-watch.ts', '--dry-run'],
  ['tell-quiet-failures.ts', 'A workflow'],
  ['uptime-check.ts', '--dry-run'],
  ['workerRoutes.ts', 'worker-routes.json'],
];

let dir: string;
let stub: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'linked-7553-'));
  symlinkSync(resolve('scripts'), join(dir, 'linked'));
  stub = join(dir, 'stub.mjs');
  writeFileSync(stub, `import { writeSync } from 'node:fs';\nglobalThis.fetch = () => { writeSync(1, '${ASKED}'); process.exit(${ASKED_CODE}); };\n`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const node = (args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', '--import', pathToFileURL(stub).href, ...args], {
  encoding: 'utf8', env: { PATH: dir, HOME: dir, GITHUB_TOKEN: 'none', GH_TOKEN: 'none', STEPS: 'success A step' },
});

describe('a checking script started from a linked folder (CIV-7553)', () => {
  it.each(SCRIPTS)('%s does its check', (script, ...args) => {
    const run = node([join(dir, 'linked/ops', script), ...args]);
    expect(run, run.stderr).toMatchObject({ status: ASKED_CODE, stdout: expect.stringContaining(ASKED) });
  }, 30_000);

  it.each(SCRIPTS)('%s does nothing when another script imports it', script => {
    const run = node(['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(resolve('scripts/ops', script)).href)});`, 'not-a-file']);
    expect(run, run.stderr).toMatchObject({ status: 0, stdout: '' });
  }, 30_000);
});
