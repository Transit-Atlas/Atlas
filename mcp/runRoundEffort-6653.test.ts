// CIV-6653 (Ryan, via the manager, 2026-12-21): agy may test the MCP "but never on a top-tier model". An agy round names
// its model and its effort, never a High or XHigh model or a high, xhigh or max effort; each refusal stops before any call.
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RUNNER = path.resolve(__dirname, 'run-round.py');

function round(app: string, extra: string[]) {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'run-round-effort-')), 'round');
  const p = spawnSync('python3', ['-B', RUNNER, '--app', app, '--server', 'local', '--questions', '/dev/null', '--out', out, '--dry-run', ...extra], { encoding: 'utf8' });
  return { status: p.status, err: p.stderr };
}

describe('run-round.py agy model and effort (CIV-6653)', () => {
  it('refuses an agy round with no --model', () => {
    const r = round('agy', ['--effort', 'low']);
    expect(r.status).toBe(2);
    expect(r.err).toContain('agy needs --model');
  });
  it('refuses a top-tier agy model', () => {
    for (const model of ['gemini-4-hydrogen-high', 'gemini-helium-xhigh', 'gemini-helium-XHigh']) {
      const r = round('agy', ['--model', model, '--effort', 'low']);
      expect(r.status).toBe(2);
      expect(r.err).toContain('never runs a top-tier model');
    }
  });
  it('refuses an agy round with no --effort', () => {
    const r = round('agy', ['--model', 'gemini-helium-low']);
    expect(r.status).toBe(2);
    expect(r.err).toContain('agy needs --effort');
  });
  it('refuses a high, xhigh or max agy effort', () => {
    for (const effort of ['high', 'xhigh', 'max']) {
      const r = round('agy', ['--model', 'gemini-helium-low', '--effort', effort]);
      expect(r.status).toBe(2);
      expect(r.err).toContain(`never runs at effort ${effort}`);
    }
  });
  it('refuses --effort for another app', () => {
    const r = round('claude', ['--effort', 'low']);
    expect(r.status).toBe(2);
    expect(r.err).toContain('--effort is for --app agy');
  });
  it('lets a low model at low effort through', () => {
    const r = round('agy', ['--model', 'gemini-4-hydrogen-low', '--effort', 'low']);
    expect(r.err).not.toContain('error:');
  });
});
