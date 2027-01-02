import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

// CIV-7817: the public address can refuse GitHub's machines. The backup publish took a refusal for "nothing newer is live".
const workflow = load(readFileSync('.github/workflows/publish-pending-release.yml', 'utf8')) as { jobs: Record<string, { steps: Array<{ id?: string; run?: string; env?: Record<string, string> }> }> };
const step = Object.values(workflow.jobs).flatMap(job => job.steps).find(s => s.id === 'restore')!;

/** Runs the step's last part, from the pending release's date on, with `npx` answering `live` and storage's command line left alone. */
function restore(live: string, npxExit = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'pointer-7817-'));
  try {
    mkdirSync(join(dir, 'tmp'));
    writeFileSync(join(dir, 'tmp/atlas-release-manifest.json'), '{"generatedAt":"2027-01-04T15:00:00.000Z"}');
    writeFileSync(join(dir, 'npx'), `#!/bin/sh\necho '${live}'\nexit ${npxExit}\n`);
    chmodSync(join(dir, 'npx'), 0o755);
    const script = step.run!.slice(step.run!.indexOf('pending=$('));
    const ran = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: join(dir, 'out.txt') } });
    let out = '';
    try { out = readFileSync(join(dir, 'out.txt'), 'utf8'); } catch { /* the step wrote none */ }
    return { code: ran.status, said: ran.stdout, out };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

it('the backup publish drops a release the live one is as new as, and keeps a newer one', () => {
  expect(restore('2027-01-04T16:00:00.000Z')).toMatchObject({ code: 0, out: 'stale=true\n' });
  expect(restore('2027-01-04T15:00:00.000Z')).toMatchObject({ code: 0, out: 'stale=true\n' });
  expect(restore('2026-12-30T15:00:00.000Z')).toMatchObject({ code: 0, out: '' });
});

it('the backup publish stops when it cannot tell which release is live', () => {
  const unread = restore('', 1);
  expect(unread.code).toBe(1);
  expect(unread.said).toContain('::error::Could not read which release is live.');
});

it('the backup publish reads the live release from storage, with the read-only keys', () => {
  expect(step.env!.R2_ACCESS_KEY_ID).toBe('${{ secrets.R2_RO_ACCESS_KEY_ID }}');
  expect(step.env!.R2_SECRET_ACCESS_KEY).toBe('${{ secrets.R2_RO_SECRET_ACCESS_KEY }}');
  expect(step.run).toContain("r2Get('atlas/release.json')");
  expect(step.run).not.toMatch(/curl|R2_PUBLIC_URL/);
});

it('the daily MCP files rebuild reads the live release from storage', () => {
  const code = readFileSync('mcp/releaseMcpFiles.ts', 'utf8');
  const livePointer = code.slice(code.indexOf('async function livePointer'), code.indexOf('\n}', code.indexOf('async function livePointer')));
  expect(livePointer).toContain('r2Get(RELEASE_POINTER_KEY)');
  expect(livePointer).not.toMatch(/fetch\(|r2PublicUrl/);
});
