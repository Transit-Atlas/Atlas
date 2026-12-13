/**
 * CIV-3199: .githooks/commit-msg asks a commit that changes the MCP gate's pins for an "MCP-pins:" line. A merge of a branch
 * whose own pin commits each say why passes without one (the first merge of the gate was refused, 2026-12-10).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOK = resolve(import.meta.dirname, '../../.githooks/commit-msg');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'pins-hook-'));
  dirs.push(dir);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'core.hooksPath', '/dev/null');
  mkdirSync(join(dir, 'mcp/gate/pins'), { recursive: true });
  const pins = (text: string, id = 'a') => writeFileSync(join(dir, `mcp/gate/pins/${id}.txt`), text);
  pins('ok: true\n[]\n');
  writeFileSync(join(dir, 'other.txt'), 'a\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  /** Runs the hook on a message, as git would for the commit being made; true when it lets the commit through. */
  const hookPasses = (message: string) => {
    const msg = join(dir, 'MSG');
    writeFileSync(msg, message);
    return spawnSync('sh', [HOOK, msg], { cwd: dir, encoding: 'utf8' }).status === 0;
  };
  return { dir, git, pins, hookPasses };
}

describe('commit-msg: MCP-pins line (CIV-3199)', () => {
  it('blocks a plain commit that changes the pins without a reason, and passes one with it', () => {
    const r = repo();
    r.pins('[1]\n');
    r.git('add', '.');
    expect(r.hookPasses('Change pins\n')).toBe(false);
    expect(r.hookPasses('Change pins\n\nMCP-pins: answers moved (test)\n')).toBe(true);
  });

  it('blocks a new pin file without a reason (one file per pin, CIV-5200)', () => {
    const r = repo();
    r.pins('ok: true\nnew\n', 'b');
    r.git('add', '.');
    expect(r.hookPasses('Add a call\n')).toBe(false);
    expect(r.hookPasses('Add a call\n\nMCP-pins: one new call (test)\n')).toBe(true);
  });

  it('passes a commit that changes no pin', () => {
    const r = repo();
    writeFileSync(join(r.dir, 'other.txt'), 'c\n');
    r.git('add', '.');
    expect(r.hookPasses('Other\n')).toBe(true);
  });

  it('passes a merge whose branch commits each gave a reason', () => {
    const r = repo();
    r.git('switch', '-q', '-c', 'gate');
    r.pins('[1]\n');
    r.git('add', '.');
    r.git('commit', '-q', '-m', 'Pins\n\nMCP-pins: first pins');
    r.git('switch', '-q', 'main');
    writeFileSync(join(r.dir, 'other.txt'), 'b\n');
    r.git('commit', '-q', '-am', 'main moves');
    r.git('merge', '-q', '--no-ff', '--no-commit', 'gate');
    expect(r.hookPasses('Merge gate\n')).toBe(true);
  });

  it('blocks a merge that brings in a pin change with no reason', () => {
    const r = repo();
    r.git('switch', '-q', '-c', 'gate');
    r.pins('[1]\n');
    r.git('add', '.');
    r.git('commit', '-q', '-m', 'Pins with no reason');
    r.git('switch', '-q', 'main');
    writeFileSync(join(r.dir, 'other.txt'), 'b\n');
    r.git('commit', '-q', '-am', 'main moves');
    r.git('merge', '-q', '--no-ff', '--no-commit', 'gate');
    expect(r.hookPasses('Merge gate\n')).toBe(false);
  });
});
