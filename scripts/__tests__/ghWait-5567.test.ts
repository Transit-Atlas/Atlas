/**
 * CIV-5567: the cloud-check polls spent the GitHub API limit (0 of 5000 on 2026-12-14): every 5-30 seconds, with a
 * rate-limit error read as "no run yet". scripts/ops/gh-wait.sh paces the polls and waits out a spent limit; these run
 * it with a fake gh, sleep and clock.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const HELPER = join(ROOT, 'scripts/ops/gh-wait.sh');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Runs `script` in bash with gh-wait.sh sourced, a fake gh (its rate_limit answer and whether other calls fail), a sleep that logs. */
function run(script: string, gh: { fail: boolean; remaining: number; reset: number }, now = 1_000_000, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ghwait-'));
  dirs.push(dir);
  const fakeGh = join(dir, 'gh');
  writeFileSync(fakeGh, `#!/bin/bash
if [ "$1" = api ] && [ "$2" = rate_limit ]; then echo "${gh.remaining} ${gh.reset}"; exit 0; fi
echo "called $*" >> "${dir}/calls"
${gh.fail ? 'echo "API rate limit exceeded" >&2; exit 1' : 'echo 12345; exit 0'}
`);
  chmodSync(fakeGh, 0o755);
  const fakeSleep = join(dir, 'sleep');
  writeFileSync(fakeSleep, `#!/bin/bash\necho "$1" >> "${dir}/slept"\n`);
  chmodSync(fakeSleep, 0o755);
  const r = spawnSync('bash', ['-c', `. "${HELPER}"; ${script}`], {
    encoding: 'utf8',
    env: { ...process.env, GH_SECURITY_BIN: 'no-keychain', GH_BIN: fakeGh, GH_WAIT_SLEEP: fakeSleep, GH_WAIT_NOW: `echo ${now}`, ...env },
  });
  const file = (f: string) => { try { return readFileSync(join(dir, f), 'utf8').trim(); } catch { return ''; } };
  return { out: r.stdout.trim(), err: r.stderr, slept: file('slept'), calls: file('calls') };
}

describe('gh-wait.sh: paced, rate-limit-aware GitHub polls (CIV-5567)', () => {
  it('polls every 30 seconds for the first 2 minutes, then every 120', () => {
    const r = run('for w in 0 60 119 120 600; do gh_poll_delay $w; done', { fail: false, remaining: 5000, reset: 0 });
    expect(r.out.split('\n')).toEqual(['30', '30', '30', '120', '120']);
  });

  it('a call that works prints its output and sleeps nothing', () => {
    const r = run('gh_poll run list; echo "rc=$?"', { fail: false, remaining: 4000, reset: 0 });
    expect(r.out).toBe('12345\nrc=0');
    expect(r.slept).toBe('');
  });

  it('a spent limit waits until its reset (plus 5 seconds), then returns 1 so the caller polls again', () => {
    const r = run('gh_poll run list; echo "rc=$? slept=$GH_WAIT_SLEPT"', { fail: true, remaining: 0, reset: 1_000_600 });
    expect(r.slept).toBe('605');
    expect(r.out).toBe('rc=1 slept=605');
    expect(r.err).toContain('GitHub API limit reached');
  });

  it('another failure (limit not spent) returns 1 without waiting, and never exits the caller', () => {
    const r = run('gh_poll run list; echo "rc=$? still here"', { fail: true, remaining: 4999, reset: 1_000_600 });
    expect(r.out).toBe('rc=1 still here');
    expect(r.slept).toBe('');
  });

  it('a call that hangs is stopped at its limit and asked again, never waited on (CIV-6704)', () => {
    const r = run('gh_timed sleep 30; echo "rc $?"; gh_timed sh -c "echo hi; exit 3"; echo "rc $?"', { fail: false, remaining: 5000, reset: 0 }, 1_000_000, { GH_CALL_SEC: '1' });
    expect(r.out.split('\n')).toEqual(['rc 124', 'hi', 'rc 3']);
  });

  it('says how long the Mac was asleep during a wait, and nothing when it was not (CIV-6704)', () => {
    // The stand-in clock moves on by the pause asked for, then by 6,495 s (the lid closed) in one 15-second part.
    const r = run('gh_now() { cat "$C"; }; GH_WAIT_SLEEP=nap; nap() { echo $(( $(cat "$C") + ${JUMP:-$1} )) > "$C"; };'
      + ' C=$(mktemp); echo 1000 > "$C"; gh_pause 120; gh_asleep_note; echo "- $(cat "$C")"; JUMP=6495; gh_pause 120; gh_asleep_note; rm -f "$C"', { fail: false, remaining: 5000, reset: 0 });
    expect(r.out.split('\n')).toEqual(['- 1120', 'The Mac was asleep for 108 min of this wait; the cloud run went on without it.']);
  });

  it('a pause ends as soon as the Mac wakes, and adds up every stretch of sleep (CIV-6704)', () => {
    // Each nap moves the stand-in clock by the next number in $STEPS: awake for 15 s, then asleep twice.
    const r = run('gh_now() { cat "$C"; }; GH_WAIT_SLEEP=nap; nap() { set -- $STEPS; echo $(( $(cat "$C") + $1 )) > "$C"; shift; STEPS="$*"; N=$((N + 1)); };'
      + ' C=$(mktemp); echo 1000 > "$C"; N=0; STEPS="15 1015 615 15"; gh_pause 120; echo "$N"; gh_pause 120; echo "$N"; gh_asleep_note; rm -f "$C"', { fail: false, remaining: 5000, reset: 0 });
    expect(r.out.split('\n')).toEqual(['2', '3', 'The Mac was asleep for 26 min of this wait; the cloud run went on without it.']);
  });

  it('every cloud poll goes through it: merge-batch-lib.sh polls with gh_poll and gh_poll_delay, with no bare gh run list', () => {
    const lib = readFileSync(join(ROOT, 'scripts/ops/merge-batch-lib.sh'), 'utf8');
    expect(lib).toMatch(/\. "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/gh-wait\.sh"/);
    expect(lib).toMatch(/gh_poll run list/);
    expect(lib).toMatch(/gh_poll_delay/);
    expect(lib).not.toMatch(/\$\(gh run list/);
  });

  it('a finished result is downloaded through it too, never asked for once (CIV-6282)', () => {
    const lib = readFileSync(join(ROOT, 'scripts/ops/merge-batch-lib.sh'), 'utf8');
    expect(lib).toMatch(/gh_download "\$dir" result\.txt/);
    expect(lib).not.toMatch(/(^|[^_])gh run download/m);
  });
});

describe('gh_download: a finished run\'s result (CIV-6282)', () => {
  /** A fake gh whose download answers are, in order: "limit" (refused, limit spent), "fail" (refused), "empty" (nothing saved), "ok". */
  function download(answers: string[]) {
    const dir = mkdtempSync(join(tmpdir(), 'ghdownload-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'answers'), `${answers.join('\n')}\n`);
    const fakeGh = join(dir, 'gh');
    writeFileSync(fakeGh, `#!/bin/bash
last=$(cat "${dir}/last" 2>/dev/null)
if [ "$1" = api ]; then [ "$last" = limit ] && echo "0 1000600" || echo "4000 1000600"; exit 0; fi
last=$(head -1 "${dir}/answers"); sed '1d' "${dir}/answers" > "${dir}/rest"; mv "${dir}/rest" "${dir}/answers"; echo "$last" > "${dir}/last"
echo "$*" >> "${dir}/calls"
case "$last" in ok) echo PASS > "${dir}/out/result.txt";; empty) ;; *) exit 1;; esac
`);
    chmodSync(fakeGh, 0o755);
    const fakeSleep = join(dir, 'sleep');
    writeFileSync(fakeSleep, `#!/bin/bash\necho "$1" >> "${dir}/slept"\n`);
    chmodSync(fakeSleep, 0o755);
    const r = spawnSync('bash', ['-c', `mkdir "${dir}/out"; . "${HELPER}"; gh_download "${dir}/out" result.txt 77 -n merge-check-result; echo "rc=$?"`], {
      encoding: 'utf8', env: { ...process.env, GH_SECURITY_BIN: 'no-keychain', GH_BIN: fakeGh, GH_WAIT_SLEEP: fakeSleep, GH_WAIT_NOW: 'echo 1000000' },
    });
    const lines = (f: string) => { try { return readFileSync(join(dir, f), 'utf8').trim().split('\n'); } catch { return []; } };
    return { rc: r.stdout.trim(), slept: lines('slept'), calls: lines('calls') };
  }

  it('takes the result the first time when it can', () => {
    const r = download(['ok']);
    expect(r).toMatchObject({ rc: 'rc=0', slept: [] });
    expect(r.calls[0]).toMatch(/^run download 77 -n merge-check-result -D /);
  });

  it('waits for the reset when the limit is spent, then takes the result', () => {
    expect(download(['limit', 'ok'])).toMatchObject({ rc: 'rc=0', slept: ['605'] });
  });

  it('tries again after another failure or an empty download, and gives up after three', () => {
    expect(download(['fail', 'empty', 'ok'])).toMatchObject({ rc: 'rc=0', slept: ['10', '10'] });
    const none = download(['fail', 'fail', 'fail', 'ok']);
    expect(none.rc).toBe('rc=1');
    expect(none.calls).toHaveLength(3);
  });

  it('gives up after two resets rather than waiting for ever', () => {
    expect(download(['limit', 'limit', 'limit', 'limit', 'limit', 'limit']).rc).toBe('rc=1');
  });
});
