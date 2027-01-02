import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// CIV-6012: www and the bare address are live, so the switch script must refuse to touch them, or the live project's bot check, unless
// today's date is given. Every outside tool is replaced by one that only notes it was called.
const dir = mkdtempSync(join(tmpdir(), 'site-switch-'));
const called = join(dir, 'called');
for (const tool of ['curl', 'dig', 'npx', 'vercel', 'openssl']) {
  writeFileSync(join(dir, tool), `#!/bin/sh\necho ${tool} >> "${called}"\nexit 1\n`);
  chmodSync(join(dir, tool), 0o755);
}
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const run = (...args: string[]) => spawnSync('bash', [resolve('scripts/ops/site-switch.sh'), ...args], {
  encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: `${dir}${delimiter}${process.env.PATH}`, SITE_SWITCH_SAVED: join(dir, 'dns.json') },
});

describe('the site switch script leaves the live names alone (CIV-6012)', () => {
  const live = [['switch', 'www'], ['switch', 'apex'], ['back', 'www'], ['back', 'apex'], ['back', 'www', '--anyway'], ['bot-check', 'log'],
    ['bot-check', 'challenge'], ['bot-check', 'publish', 'log', 'abc'], ['bot-check', 'discard', 'yes'], ['bot-check', 'log', '--project=atlas']];
  it.each(live)('refuses %s %s without today’s date, before any outside call', (...args) => {
    for (const day of [[], ['--live='], ['--live=2026-12-01']]) {
      const { status, stderr } = run(...args, ...day);
      expect(stderr).toContain('Refused, nothing changed');
      expect(status).toBe(3);
    }
    expect(existsSync(called)).toBe(false);
  });
  it('refuses any other project name, so an ID can’t stand in for the live one', () => {
    expect(run('bot-check', 'log', '--project=prj_123').status).toBe(2);
    expect(existsSync(called)).toBe(false);
  });
});
