/**
 * CIV-6288: another project spent the GitHub account's hourly limit and Atlas's checks stopped. gh_read asks on Atlas's own
 * read-only app when this Mac has its key, and on the normal sign-in otherwise. Fake gh, keychain and curl; the key is made here.
 */
import { generateKeyPairSync, verify } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const item = `12 34 ${Buffer.from(privateKey.export({ type: 'pkcs1', format: 'pem' }) as string).toString('base64')}`;
const NOW = 1_000_000;

function run(script: string, o: { item?: string; saved?: string; appFails?: boolean; noToken?: boolean; env?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ghapp-')); dirs.push(dir);
  const bin = (name: string, body: string) => { const f = join(dir, name); writeFileSync(f, `#!/bin/bash\n${body}\n`); chmodSync(f, 0o755); return f; };
  if (o.item) writeFileSync(join(dir, 'item'), o.item);
  if (o.saved) writeFileSync(join(dir, 'saved'), o.saved);
  const env = {
    ...process.env, GITHUB_ACTIONS: '', GH_TOKEN: '', GH_WAIT_NOW: `echo ${NOW}`, ...o.env,
    GH_BIN: bin('gh', `echo "\${GH_TOKEN:-own} $*" >> "${dir}/calls"\n${o.appFails ? 'if [ -n "$GH_TOKEN" ]; then echo half; exit 1; fi\n' : ''}echo answer`),
    GH_SECURITY_BIN: bin('security', `echo "$*" >> "${dir}/args"\nif [ "$1" = -i ]; then cat > "${dir}/stored"; exit 0; fi\ncase "$3" in *-token) cat "${dir}/saved" 2>/dev/null;; *) cat "${dir}/item" 2>/dev/null;; esac`),
    GH_CURL_BIN: bin('curl', `echo "$*" >> "${dir}/args"\ncat > "${dir}/header"\n${o.noToken ? 'echo \'{"message":"Bad credentials"}\'' : 'printf \'{\\n  "token": "made-up-token",\\n  "expires_at": "x"\\n}\''}`),
  };
  const r = spawnSync('bash', ['-c', `. "${join(ROOT, 'scripts/ops/gh-wait.sh')}"; ${script}`], { encoding: 'utf8', env });
  const file = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').trim() : '');
  return { out: r.stdout.trim(), err: r.stderr, calls: file('calls'), args: file('args'), header: file('header'), stored: file('stored') };
}

describe("gh_read: Atlas's own GitHub limit (CIV-6288)", () => {
  it('asks on the app, with a request GitHub can check against the key, and saves the token', () => {
    const r = run('gh_read run list', { item });
    expect(r.out).toBe('answer');
    expect(r.calls).toBe('made-up-token run list');
    const [head, body, sig] = r.header.match(/Bearer ([^"]+)"/)![1].split('.');
    expect(verify('RSA-SHA256', Buffer.from(`${head}.${body}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toEqual({ iat: NOW - 60, exp: NOW + 540, iss: '12' });
    expect(r.args).toContain('/app/installations/34/access_tokens');
    expect(r.stored).toContain(`${NOW + 3300} made-up-token`);
  });

  it('never puts the key or a token on a command line, or prints one', () => {
    const r = run('gh_read run list', { item });
    for (const secret of ['made-up-token', 'Bearer', item.split(' ')[2]]) for (const text of [r.args, r.out, r.err]) expect(text).not.toContain(secret);
  });

  it('reuses a saved token until it ends', () => {
    const fresh = run('gh_read run list', { item, saved: `${NOW + 60} saved-token` });
    expect([fresh.calls, fresh.header]).toEqual(['saved-token run list', '']);
    expect(run('gh_read run list', { item, saved: `${NOW - 1} saved-token` }).calls).toBe('made-up-token run list');
  });

  it('uses the normal sign-in with no key, on GitHub, or when no token comes back', () => {
    expect(run('gh_read run list').calls).toBe('own run list');
    expect(run('gh_read run list', { item, env: { GITHUB_ACTIONS: 'true' } }).calls).toBe('own run list');
    expect(run('gh_read run list', { item, noToken: true }).calls).toBe('own run list');
  });

  it("asks again on the normal sign-in when the app's call fails, and keeps only that answer", () => {
    const r = run('gh_read run list', { item, appFails: true });
    expect(r.calls.split('\n')).toEqual(['made-up-token run list', 'own run list']);
    expect(r.out).toBe('answer');
  });

  it('the polls go through it', () => {
    expect(run('gh_poll run list', { item }).calls).toBe('made-up-token run list');
  });
});
