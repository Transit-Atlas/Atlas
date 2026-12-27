import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// CIV-4856: merge-ready.sh --cloud pushes a check/ tag and moves main on the cloud's result. Each test builds a
// throwaway repo with a bare "origin"; a stand-in gh plays the workflow by running merge-check-cloud.sh on a clone
// of the pushed tag, with stand-in check runners that fail any command naming "fail-me".
const SCRIPT = resolve('scripts/ops/merge-ready.sh');
const CLOUD = resolve('scripts/ops/merge-check-cloud.sh');
// The cloud job that runs these tests sets the scripts' own switches (CHECK_ONLY, CHECK_GROUPS ...): drop them here.
const outerEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([k]) => !['CHECK_ONLY', 'CHECK_GROUPS', 'MERGE_ONLY', 'MERGE_CHECK_INSTALLED', 'VERCEL_BUILD', 'GITHUB_STEP_SUMMARY'].includes(k)));
const ENV = {
  ...outerEnv,
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
};

let dir: string;
let repo: string;
let origin: string;
let tools: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: ENV, encoding: 'utf8' }).trim();
const write = (file: string, text: string) => {
  mkdirSync(join(repo, file, '..'), { recursive: true });
  writeFileSync(join(repo, file), text);
};
const commit = (msg: string) => { git('add', '-A'); git('commit', '-q', '-m', msg, '-m', 'Visible: no - a test change'); };
const branch = (name: string, file: string, text: string) => {
  git('switch', '-q', '-c', name, 'main');
  write(file, text);
  commit(name);
  git('switch', '-q', 'main');
};
const merge = (extra: Record<string, string>, ...args: string[]) => spawnSync('bash', [SCRIPT, ...args], {
  cwd: repo,
  env: {
    ...ENV, ...extra, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, ATLAS_TOOLS_DIR: tools, MERGE_CLOUD_POLL_SEC: '0',
    MERGE_READY_LOCK: join(dir, 'merge-ready.lock'), ATLAS_CHATS_FILE: join(dir, 'chats.md'), ATLAS_HEAVY_SLOTS_FILE: join(dir, 'slots'),
  },
  encoding: 'utf8',
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'merge-cloud-'));
  repo = join(dir, 'repo');
  origin = join(dir, 'origin.git');
  tools = join(dir, 'tools');
  for (const d of [repo, tools, join(dir, 'bin')]) mkdirSync(d);
  for (const name of ['run-checks.sh', 'run-heavy.sh']) {
    const p = join(tools, name);
    writeFileSync(p, `#!/bin/bash\necho "$*" >> "${join(dir, 'ran.log')}"\ncase "$*" in *fail-me*) echo " FAIL  src/fail-me.test.ts > adds up"; echo "AssertionError: expected 3 to be 2"; exit 1;; esac\nexit 0\n`);
    chmodSync(p, 0o755);
  }
  // The stand-in gh: "run list" reports one finished run; "run download" runs the cloud half on the newest check/ tag
  // (as merge-check-tag.yml does), writes its result where asked, then deletes the tag (the workflow's last job).
  // FAKE_TREE swaps the result's tree line, to stand for a cloud that checked different files.
  // CIV-6928: the test's own clock for "date +%s", a second later at every reading: tags are named by the second, and two quick
  // runs in one real second made the same tag (exit 2, not the result under test).
  const date = join(dir, 'bin', 'date'), now = join(dir, 'now');
  writeFileSync(now, `${Math.floor(Date.now() / 1000)}\n`);
  writeFileSync(date, `#!/bin/bash\n[ "$*" = +%s ] || exec /bin/date "$@"\nn=$(($(cat "${now}") + 1)); echo "$n" > "${now}"; echo "$n"\n`);
  chmodSync(date, 0o755);
  const gh = join(dir, 'bin', 'gh');
  writeFileSync(gh, `#!/bin/bash
set -e
case "$1 $2" in
  "run list") echo "1 \${RUN_STATUS:-completed} https://example.test/run/1" ;;
  # JOBS: the run's own job list, read with the question the script asks (CIV-7357).
  "api repos/{owner}/{repo}/actions/runs/1/jobs?per_page=100") [ -z "$JOBS" ] || { jq -r "$4" <<< "$JOBS"; exit 0; }; [ "$NO_RESULT" = none ] || echo "77 failure Check the rest together" ;;
  "api repos/{owner}/{repo}/actions/jobs/77/logs") echo "2026-12-16T19:00:00.1Z src/big.ts is 602 lines, limit 600"; echo "2026-12-16T19:00:00.2Z ##[error]Process completed with exit code 1." ;;
  "run download")
    [ -z "$NO_RESULT" ] || exit 1
    out="\${@: -1}"
    # CIV-7655: the four groups' own results and the merges made beside them, as merge-check-tag.yml's check jobs make them.
    # BAD_GROUP: that group's result is GROUP_SAYS instead (empty: it has none). NO_READY: the merges weren't made.
    case "$*" in *merge-check-ready*)
      tag="$(git -C "${origin}" for-each-ref --sort=-creatordate --format='%(refname:short)' 'refs/tags/check/*' | head -1)"
      work="$(mktemp -d)"; git clone -q "${origin}" "$work/c" && cd "$work/c"; git cat-file tag "$tag" | sed '1,/^$/d' > "$work/msg"
      half() { mkdir -p "\${@: -1}"; git checkout -q --force "$tag"; MERGE_CHECK_HEAVY="${tools}/run-heavy.sh" MERGE_CHECK_RUNNER="${tools}/run-checks.sh" MERGE_CHECK_INSTALL=true MERGE_CHECK_AGENCY_DATA=true \\
        CHECK_ONLY="$1" CHECK_GROUPS="$2" bash "${CLOUD}" "$work/msg" "$4/$3" > /dev/null 2>&1; }
      for g in types static tests build; do half 1 "$g" "$g.txt" "$out/merge-check-group-$g"; done
      [ -z "$BAD_GROUP" ] || printf '%b' "$GROUP_SAYS" > "$out/merge-check-group-$BAD_GROUP/$BAD_GROUP.txt"
      [ -n "$NO_READY" ] || half 0 none result.txt "$out/merge-check-ready"
      rm -rf "$work"; exit 0 ;;
    esac
    # A run picked up again: its tag is gone, its result is still there (CIV-6282).
    [ ! -d "${join(dir, 'result')}" ] || [ -n "$(git -C "${origin}" tag --list 'check/*')" ] || { cp "${join(dir, 'result')}"/* "$out/"; exit 0; }
    tag="$(git -C "${origin}" for-each-ref --sort=-creatordate --format='%(refname:short)' 'refs/tags/check/*' | head -1)"
    work="$(mktemp -d)"
    git clone -q "${origin}" "$work/c" && cd "$work/c" && git checkout -q "$tag"
    git cat-file tag "$tag" | sed '1,/^$/d' > "$work/msg"
    MERGE_CHECK_HEAVY="${tools}/run-heavy.sh" MERGE_CHECK_RUNNER="${tools}/run-checks.sh" MERGE_CHECK_INSTALL=true MERGE_CHECK_AGENCY_DATA=true \\
      bash "${CLOUD}" "$work/msg" "$out/result.txt" > "${join(dir, 'cloud.log')}" 2>&1
    rm -rf "${join(dir, 'result')}"; cp -R "$out" "${join(dir, 'result')}"
    # MOVE_BRANCH: a chat commits to that branch while the cloud runs (CIV-4856's first real run).
    [ -z "$MOVE_BRANCH" ] || { git -C "${repo}" commit-tree -p "$MOVE_BRANCH" -m later "$MOVE_BRANCH^{tree}" | xargs git -C "${repo}" update-ref "refs/heads/$MOVE_BRANCH"; }
    [ -z "$FAKE_TREE" ] || sed -i.bak "s/^tree .*/tree $FAKE_TREE/" "$out/result.txt"
    # STRIP_FINAL: a cloud run from before CIV-5842 sends no merges. FAKE_FINAL: it names merges it didn't send.
    [ -z "$STRIP_FINAL" ] || sed -i.bak '/^final /d' "$out/result.txt"
    [ -z "$FAKE_FINAL" ] || sed -i.bak "s/^final .*/final $FAKE_FINAL/" "$out/result.txt"
    git -C "${origin}" tag -d "$tag" > /dev/null
    rm -rf "$work" ;;
  *) exit 1 ;;
esac
`);
  chmodSync(gh, 0o755);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin], { env: ENV });
  git('init', '-q', '-b', 'main');
  write('docs/a.md', 'v1\n');
  write('src/x.ts', 'export const x = 1;\n');
  commit('one');
  git('remote', 'add', 'origin', origin);
  git('push', '-q', 'origin', 'main');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('merge-ready.sh --cloud (CIV-4856)', { timeout: 60_000 }, () => {
  describe('a run is finished once its checks are, whatever its clean-up job is doing (CIV-7357)', () => {
    const waitOn = (...jobs: [name: string, status: string][]) => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      return merge({
        RUN_STATUS: 'queued', JOBS: JSON.stringify({ jobs: jobs.map(([name, status]) => ({ name, status })) }),
        MERGE_CLOUD_WAIT_MIN: '1', MERGE_CLOUD_FALLBACK: '0', GH_WAIT_SLEEP: 'true',
      }, 'admin/good', 'CIV-1', '--cloud');
    };
    const checks: [string, string][] = [['Check types', 'completed'], ['Check tests', 'completed'], ['plan', 'completed']];

    it('delete-tag still waiting for a runner: finished, and main moves', () => {
      const r = waitOn(...checks, ['Merge for the tree', 'completed'], ['delete-tag', 'queued']);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(git('show', 'main:src/x.ts')).toContain('x = 2');
    });

    it('a check still queued: not finished', () => {
      const r = waitOn(...checks, ['Merge for the tree', 'queued'], ['delete-tag', 'queued']);
      expect(r.status, r.stdout + r.stderr).toBe(5);
      expect(r.stderr).toContain('did not finish within 1 minutes');
    });

    it('every job listed has ended but later ones are not listed yet: not finished', () => {
      const r = waitOn(...checks);
      expect(r.status, r.stdout + r.stderr).toBe(5);
      expect(r.stderr).toContain('did not finish within 1 minutes');
    });
  });

  describe('all four checks passed: main moves without waiting for plan and result to start (CIV-7655)', () => {
    const waiting = (extra: Record<string, string> = {}, text = 'export const x = 2;\n') => {
      branch('admin/good', 'src/x.ts', text);
      const r = merge({
        RUN_STATUS: 'queued', MERGE_CLOUD_WAIT_MIN: '1', MERGE_CLOUD_FALLBACK: '0', GH_WAIT_SLEEP: 'true',
        JOBS: JSON.stringify({ jobs: [...['types', 'static', 'tests', 'build'].map(g => ({ name: `Check ${g}`, status: 'completed' })), { name: 'plan', status: 'queued' }] }), ...extra,
      }, 'admin/good', 'CIV-1', '--cloud');
      return { code: r.status, said: r.stdout + r.stderr, main: git('show', 'main:src/x.ts') };
    };
    const stays = (r: ReturnType<typeof waiting>) => {
      expect(r.code, r.said).toBe(5);
      expect(r.said).toContain('did not finish within 1 minutes');
      expect(r.main).toContain('x = 1');
    };

    it('main gets the merges the cloud made', () => {
      const r = waiting();
      expect(r.code, r.said).toBe(0);
      expect(r.said).toContain("Took the cloud's merges");
      expect(r.main).toContain('x = 2');
    });

    for (const group of ['types', 'static', 'tests', 'build']) {
      it(`${group} failed: main waits for the whole run`, () => stays(waiting({ BAD_GROUP: group, GROUP_SAYS: 'fail a check\\n' })));
    }
    for (const [what, says] of [['stopped', 'stop setup failed\\n'], ['left no result', ''], ['said something unknown', 'ok\\nmaybe\\n']]) {
      it(`a group ${what}: main waits`, () => stays(waiting({ BAD_GROUP: 'tests', GROUP_SAYS: says })));
    }
    it('a group passed on other files than the merges hold: main waits', () => stays(waiting({ BAD_GROUP: 'tests', GROUP_SAYS: `ok\\ntree ${'0'.repeat(40)}\\n` })));
    it('the merges were not made: main waits', () => stays(waiting({ NO_READY: '1' })));
    it('a check still running: main waits', () => stays(waiting({ JOBS: JSON.stringify({ jobs: ['types', 'static', 'tests', 'build'].map(g => ({ name: `Check ${g}`, status: g === 'tests' ? 'in_progress' : 'completed' })) }) })));
    it('a fault in Atlas-Internal is still named (CIV-7623)', () => {
      branch('admin/tree', 'src/x.ts', 'export const x = 2;\n');
      const tree = git('rev-parse', 'admin/tree^{tree}');
      const r = waiting({ BAD_GROUP: 'static', GROUP_SAYS: `ok\\ntree ${tree}\\ninternal ruleScope: rules-a.md:9\\n` });
      expect(r.code, r.said).toBe(0);
      expect(r.said).toContain('FIX IN ATLAS-INTERNAL (no branch caused it, none was turned back for it): ruleScope: rules-a.md:9');
    });
  });

  it('a Mac asleep during the wait is said once, and the same cloud run is picked up (CIV-6704)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    writeFileSync(join(dir, 'batch.txt'), 'admin/good|CIV-1|x is 2\n');
    // The first pause moves this clock on 110 minutes: the lid was closed.
    writeFileSync(join(dir, 'clock'), '1000000');
    const bin = (name: string, body: string) => { writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`); chmodSync(join(dir, 'bin', name), 0o755); };
    bin('fake-now', `cat "${join(dir, 'clock')}"`);
    bin('fake-sleep', `echo $(( $(cat "${join(dir, 'clock')}") + 6600 )) > "${join(dir, 'clock')}"`);
    const r = merge({ GH_WAIT_NOW: 'fake-now', GH_WAIT_SLEEP: 'fake-sleep', GH_SECURITY_BIN: 'no-keychain' }, '--batch', join(dir, 'batch.txt'), '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stderr.match(/The Mac was asleep for 110 min of this wait/g)).toHaveLength(1);
    expect(r.stdout.match(/^Pushed check\//gm)).toHaveLength(1);
    expect(git('show', 'main:src/x.ts')).toContain('x = 2');
  });

  it('leaves out a branch with a private file, and pushes or merges nothing when main itself has one (CIV-7131)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    branch('admin/story', 'docs/story.md', 'a draft\n');
    // Stands in for private-files.py: refuses any commit that holds docs/story.md.
    const checker = join(dir, 'check.py');
    writeFileSync(checker, 'import subprocess, sys\nif "docs/story.md" in subprocess.check_output(["git", "ls-tree", "-r", "--name-only", sys.argv[2]], text=True):\n    print("docs/story.md: same as a private file")\n    sys.exit(1)\n');
    writeFileSync(join(dir, 'batch.txt'), 'admin/good|CIV-1|x is 2\nadmin/story|CIV-2|a story\n');
    const r = merge({ PRIVATE_FILES_CHECK: checker }, '--batch', join(dir, 'batch.txt'), '--cloud');
    expect(r.stderr).toMatch(/REFUSED: admin\/story \(CIV-2\) Private files .*docs\/story\.md: same as a private file/);
    expect(git('show', 'main:src/x.ts')).toContain('x = 2');
    expect(git('ls-tree', '-r', '--name-only', 'main')).not.toContain('docs/story.md');

    git('merge', '-q', '--no-edit', 'admin/story');
    const head = git('rev-parse', 'main');
    branch('admin/next', 'src/z.ts', 'export const z = 1;\n');
    // The branch itself is refused too, since it starts from that main: nothing is pushed, checked on the Mac or merged.
    const again = merge({ PRIVATE_FILES_CHECK: checker }, 'admin/next', 'CIV-3', '--cloud');
    expect(again.status).not.toBe(0);
    expect(again.stdout).not.toContain('Pushed check/');
    expect(again.stdout + again.stderr).not.toContain('running the same checks on the Mac');
    expect(git('rev-parse', 'main')).toBe(head);
  });

  it('merges the branches the cloud passed, leaves out the one it failed, and cleans up the tag', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    branch('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
    writeFileSync(join(dir, 'batch.txt'), 'admin/good|CIV-1|x is 2\nadmin/bad|CIV-2|breaks\n');
    const head = git('rev-parse', 'HEAD');
    const r = merge({}, '--batch', join(dir, 'batch.txt'), '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stdout).toContain('Pushed check/civ-1-');
    expect(r.stdout).toContain('1 passed, 1 left out');
    expect(r.stdout).toMatch(/^Steps: .*checks \(cloud\) \d+s /m);
    expect(r.stdout).not.toContain('checks (Mac)');
    expect(r.stderr).toContain('admin/bad (CIV-2) does not pass the checks (the related tests)');
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('rev-parse', 'main^1')).toBe(head);
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/good (CIV-1: x is 2)');
    expect(git('branch', '--list', 'admin/good')).toBe('');
    expect(git('branch', '--list', 'admin/bad')).not.toBe('');
    // The checks ran in the "cloud" (bisecting there), nothing pushed but the tag, and no tag is left on either side.
    expect(readFileSync(join(dir, 'cloud.log'), 'utf8')).toContain('bisecting');
    expect(git('tag', '--list', 'check/*')).toBe('');
    expect(execFileSync('git', ['-C', origin, 'tag', '--list'], { encoding: 'utf8' }).trim()).toBe('');
    expect(execFileSync('git', ['-C', origin, 'rev-parse', 'main'], { encoding: 'utf8' }).trim()).toBe(head);
    expect(execFileSync('git', ['-C', origin, 'branch', '--list'], { encoding: 'utf8' }).trim()).toBe('* main');
  });

  it('prints the lines that say why a branch failed, not only the check (CIV-6282)', () => {
    branch('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
    const r = merge({}, 'admin/bad', 'CIV-2', '--cloud');
    expect(r.status, r.stdout + r.stderr).not.toBe(0);
    expect(r.stderr).toContain('  FAIL  src/fail-me.test.ts > adds up\n  AssertionError: expected 3 to be 2\n');
    expect(r.stdout + r.stderr).not.toContain('without a result');
  });

  it('names the failed job and its last lines when the run left no result (CIV-6282)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    const r = merge({ NO_RESULT: 'jobs', GH_WAIT_SLEEP: 'true' }, 'admin/good', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stderr).toContain('job "Check the rest together" ended as failure (https://example.test/run/1)');
    expect(r.stderr).toContain('  src/big.ts is 602 lines, limit 600');
    expect(r.stderr).not.toContain('without a result');
  });

  it('says "without a result" only when no job failed either (CIV-6282)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    const r = merge({ NO_RESULT: 'none', MERGE_CLOUD_FALLBACK: '0', GH_WAIT_SLEEP: 'true' }, 'admin/good', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stderr).toContain('The cloud run ended without a result (https://example.test/run/1)');
  });

  it('a merge that lost its result picks up the same run the next time (CIV-6282)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    expect(merge({ NO_RESULT: 'none', MERGE_CLOUD_FALLBACK: '0', GH_WAIT_SLEEP: 'true' }, 'admin/good', 'CIV-1', '--cloud').status).toBe(5);
    const r = merge({}, 'admin/good', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('Picking up the cloud run already made for these commits');
    expect(r.stdout).not.toContain('Pushed check/');
    expect(r.stdout).toContain("Took the cloud's merges");
  });

  // CIV-6540: split so no test runs more than two merges; five in one test ran past its time limit on a loaded machine.
  const loseResult = () => expect(merge({ NO_RESULT: 'none', MERGE_CLOUD_FALLBACK: '0', GH_WAIT_SLEEP: 'true' }, 'admin/good', 'CIV-1', '--cloud').status).toBe(5);

  it('checks again when main moved since the last check (CIV-6282)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    loseResult();
    write('docs/a.md', 'v2\n'); commit('main moves');
    loseResult();
  });

  it('checks again when the last run is old (CIV-6282)', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    loseResult();
    execFileSync('sleep', ['1.1']); // a tag's name ends in the second it was made
    const old = merge({ MERGE_CLOUD_REUSE_MIN: '0' }, 'admin/good', 'CIV-1', '--cloud');
    expect(old.stdout, old.stderr).toContain('Pushed check/civ-1-');
  });

  it('checks again when the last run failed the branch (CIV-6282)', () => {
    branch('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
    for (let k = 0; k < 2; k++) expect(merge({}, 'admin/bad', 'CIV-2', '--cloud').stdout).toContain('Pushed check/civ-2-');
  });

  describe('the cloud gives no result (CIV-6928)', () => {
    const lost = (extra: Record<string, string> = {}, ...more: string[]) => merge({ NO_RESULT: 'none', GH_WAIT_SLEEP: 'true', ...extra }, ...more, '--cloud');
    const ran = () => { try { return readFileSync(join(dir, 'ran.log'), 'utf8'); } catch { return ''; } };

    it('runs the same checks on the Mac, the Vercel build included, and moves main when they pass', () => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      const r = lost({}, 'admin/good', 'CIV-1');
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain('The cloud gave no result: running the same checks on the Mac.');
      expect(r.stdout).toMatch(/^Steps: .*checks \(cloud\) \d+s .*checks \(Mac\) \d+s /m);
      expect(ran()).toContain('npm run check:vercel');
      expect(git('show', 'main:src/x.ts')).toContain('x = 2');
      expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    });

    it('leaves main alone when the checks fail on the Mac', () => {
      branch('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
      const head = git('rev-parse', 'main');
      const r = lost({}, 'admin/bad', 'CIV-2');
      expect(r.status, r.stdout + r.stderr).toBe(5);
      expect(r.stderr).toContain('admin/bad (CIV-2) does not pass the checks');
      expect(git('rev-parse', 'main')).toBe(head);
    });

    it('runs them on the Mac when the tag cannot be pushed', () => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      git('remote', 'set-url', 'origin', join(dir, 'gone.git'));
      const r = lost({}, 'admin/good', 'CIV-1');
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stderr).toContain('Could not push the tag');
    });

    it('stops when the Mac is held to one heavy job, unless told to go on or the hold is over 2 hours old', () => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      const head = git('rev-parse', 'main'), slots = join(dir, 'slots');
      writeFileSync(slots, '1\n');
      const held = lost({}, 'admin/good', 'CIV-1');
      expect(held.status, held.stdout + held.stderr).toBe(5);
      expect(held.stderr).toContain('it is held to one heavy job');
      expect(ran()).toBe('');
      expect(git('rev-parse', 'main')).toBe(head);
      const old = new Date(Date.now() - 3 * 3600_000);
      utimesSync(slots, old, old);
      expect(lost({ MERGE_CLOUD_FALLBACK: '0' }, 'admin/good', 'CIV-1').status).toBe(5);
      expect(lost({}, 'admin/good', 'CIV-1').status).toBe(0);
    });

    it('goes on to the Mac in quiet hours with MERGE_CLOUD_FALLBACK=1', () => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      writeFileSync(join(dir, 'slots'), '1\n');
      expect(lost({ MERGE_CLOUD_FALLBACK: '1' }, 'admin/good', 'CIV-1').status).toBe(0);
    });

    it('stops, with nothing run on the Mac, when a cloud job failed or the batch changes the lockfile', () => {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      const head = git('rev-parse', 'main');
      expect(lost({ NO_RESULT: 'jobs' }, 'admin/good', 'CIV-1').status).toBe(5);
      branch('admin/lock', 'package-lock.json', '{}\n');
      const r = lost({}, 'admin/lock', 'CIV-3');
      expect(r.status, r.stdout + r.stderr).toBe(5);
      expect(r.stderr).toContain('admin/lock changes package-lock.json');
      expect(ran()).toBe('');
      expect(git('rev-parse', 'main')).toBe(head);
    });
  });

  it('merges the tip the cloud checked when the branch moves during the wait, and keeps the branch', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    const tip = git('rev-parse', 'admin/good');
    const r = merge({ MOVE_BRANCH: 'admin/good' }, 'admin/good', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('admin/good moved during the cloud check');
    expect(git('rev-parse', 'main^2')).toBe(tip);
    expect(git('rev-parse', 'admin/good')).not.toBe(tip);
  });

  it('leaves main alone when the merge made here differs from the one the cloud checked', () => {
    branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
    const head = git('rev-parse', 'HEAD');
    const r = merge({ FAKE_TREE: '0'.repeat(40) }, 'admin/good', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(8);
    expect(r.stderr).toContain('different files from the one the cloud checked');
    expect(git('rev-parse', 'main')).toBe(head);
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('branch', '--list', 'admin/good')).not.toBe('');
  });

  it('leaves a clashing branch out before anything is pushed and checks the rest (CIV-5842)', () => {
    branch('admin/one', 'docs/a.md', 'one\n');
    branch('admin/two', 'docs/a.md', 'two\n');
    writeFileSync(join(dir, 'batch.txt'), 'admin/one|CIV-1|\nadmin/two|CIV-2|\n');
    const head = git('rev-parse', 'HEAD');
    const r = merge({}, '--batch', join(dir, 'batch.txt'), '--cloud');
    // The batch's trial merges (git merge-tree) find the clash; only admin/one goes to the cloud.
    expect(r.status, r.stdout + r.stderr).toBe(5);
    expect(r.stderr).toContain('CONFLICT: admin/two (CIV-2) clashes with admin/one in: docs/a.md');
    expect(git('rev-parse', 'main^1')).toBe(head);
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/one (CIV-1)');
    expect(git('branch', '--list', 'admin/two')).not.toBe('');
  });
});

describe("merge-ready.sh --cloud takes the cloud's merges (CIV-5842)", { timeout: 60_000 }, () => {
  // A post-merge hook here logs every merge made on this "Mac"; the cloud's clone has no hooks.
  const hooks = () => {
    const h = join(dir, 'hooks');
    mkdirSync(h);
    writeFileSync(join(h, 'post-merge'), `#!/bin/sh\necho merged >> "${join(dir, 'local-merges.log')}"\n`);
    chmodSync(join(h, 'post-merge'), 0o755);
    git('config', 'core.hooksPath', h);
  };
  const localMerges = () => { try { return readFileSync(join(dir, 'local-merges.log'), 'utf8').trim().split('\n').length; } catch { return 0; } };

  it('moves main to the merges the cloud made, with no merge or hook run here', () => {
    hooks();
    branch('admin/one', 'src/x.ts', 'export const x = 2;\n');
    branch('admin/two', 'docs/a.md', 'v2\n');
    writeFileSync(join(dir, 'batch.txt'), 'admin/one|CIV-1|x is 2\nadmin/two|CIV-2|\n');
    const head = git('rev-parse', 'HEAD');
    const tips = [git('rev-parse', 'admin/one'), git('rev-parse', 'admin/two')];
    const r = merge({}, '--batch', join(dir, 'batch.txt'), '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("Took the cloud's merges");
    expect(localMerges()).toBe(0);
    expect(git('rev-parse', 'main~1^2')).toBe(tips[0]);
    expect(git('rev-parse', 'main^2')).toBe(tips[1]);
    expect(git('rev-parse', 'main~2')).toBe(head);
    expect(git('log', '-2', '--format=%s|%an')).toBe('Merge admin/two (CIV-2)|t\nMerge admin/one (CIV-1: x is 2)|t');
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
  });

  it('merges here as before when the cloud sends no merges', () => {
    hooks();
    branch('admin/one', 'src/x.ts', 'export const x = 2;\n');
    const r = merge({ STRIP_FINAL: '1' }, 'admin/one', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).not.toContain("Took the cloud's merges");
    expect(localMerges()).toBe(1);
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/one (CIV-1)');
  });

  it('leaves main alone when the cloud names merges that are not the ones it sent', () => {
    branch('admin/one', 'src/x.ts', 'export const x = 2;\n');
    const head = git('rev-parse', 'HEAD');
    const r = merge({ FAKE_FINAL: head }, 'admin/one', 'CIV-1', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(8);
    expect(git('rev-parse', 'main')).toBe(head);
    expect(git('symbolic-ref', '--short', 'HEAD')).toBe('main');
  });
});

describe('merge-check-cloud.sh check groups (CIV-4856 speed-up)', { timeout: 60_000 }, () => {
  const cloud = (env: Record<string, string>) => {
    if (!git('branch', '--list', 'admin/good')) {
      branch('admin/good', 'src/x.ts', 'export const x = 2;\n');
      branch('admin/bad', 'src/fail-me.ts', 'export const y = 1;\n');
    }
    const msg = join(dir, 'msg.txt');
    writeFileSync(msg, `base=${git('rev-parse', 'main')}\nmerge=${git('rev-parse', 'admin/good')} admin/good CIV-1\nmerge=${git('rev-parse', 'admin/bad')} admin/bad CIV-2\n`);
    const out = join(dir, 'out.txt');
    const r = spawnSync('bash', [CLOUD, msg, out], {
      cwd: repo, encoding: 'utf8',
      env: { ...ENV, MERGE_CHECK_HEAVY: join(tools, 'run-heavy.sh'), MERGE_CHECK_RUNNER: join(tools, 'run-checks.sh'), MERGE_CHECK_INSTALL: 'true', MERGE_CHECK_AGENCY_DATA: 'true', GITHUB_STEP_SUMMARY: join(dir, 'summary.md'), ...env },
    });
    const lines = readFileSync(out, 'utf8').trim().split('\n');
    // A setup failure exits non-zero (the job shows red); everything else exits 0 with its result in the file.
    expect(r.status, r.stdout + r.stderr).toBe(lines[0].startsWith('stop setup') ? 1 : 0);
    return lines;
  };

  it('stops as a setup failure, blaming no branch, when the agency data step breaks', () => {
    expect(cloud({ CHECK_ONLY: '1', CHECK_GROUPS: 'tests', MERGE_CHECK_AGENCY_DATA: 'false' })[0]).toMatch(/^stop setup failed/);
  });

  it('checks one group on the whole batch without bisecting', () => {
    const [verdict, ...why] = cloud({ CHECK_ONLY: '1', CHECK_GROUPS: 'tests' });
    expect(verdict).toBe('fail the related tests');
    // CIV-6282: the lines that say why come with it.
    expect(why).toContain('log - AssertionError: expected 3 to be 2');
    expect(why.every(line => line.startsWith('log - '))).toBe(true);
  });

  it('passes a group the batch does not break', () => {
    expect(cloud({ CHECK_ONLY: '1', CHECK_GROUPS: 'types' })).toEqual(['ok', expect.stringMatching(/^tree [0-9a-f]{40}$/)]);
  });

  it('bisects only the failing group, and only merges when none failed', () => {
    expect(cloud({ CHECK_GROUPS: 'tests' }).slice(0, 2)).toEqual(['pass 0', 'fail 1 the related tests']);
    const none = cloud({ CHECK_GROUPS: 'none' });
    expect(none.slice(0, 2)).toEqual(['pass 0', 'pass 1']);
    expect(none[2]).toMatch(/^tree [0-9a-f]{40}$/);
  });
});

describe('worker-merge-check.sh reads the same result (CIV-6282)', { timeout: 60_000 }, () => {
  const check = (extra: Record<string, string> = {}) => spawnSync('bash', [resolve('scripts/ops/worker-merge-check.sh'), 'CIV-2', 'admin/work'], {
    cwd: repo, encoding: 'utf8',
    env: { ...ENV, ...extra, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, MERGE_CLOUD_POLL_SEC: '0', GH_WAIT_SLEEP: 'true' },
  });

  it('a failed check: FAIL, its name and the lines that say why', () => {
    branch('admin/work', 'src/fail-me.ts', 'export const y = 1;\n');
    const r = check();
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toContain('FAIL: admin/work fails the related tests');
    expect(r.stdout).toContain('AssertionError: expected 3 to be 2');
  });

  it("the merge right after a branch's own check picks up that run, with the merge's own message", () => {
    branch('admin/work', 'src/x.ts', 'export const x = 2;\n');
    expect(check().status).toBe(0);
    const r = merge({}, 'admin/work', 'CIV-2', '--summary', 'x is 2', '--cloud');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('Picking up the cloud run already made for these commits');
    expect(r.stdout).not.toContain('Pushed check/');
    expect(git('log', '-1', '--format=%s')).toBe('Merge admin/work (CIV-2: x is 2)');
  });

  it('a failed job with no result: the job and its last lines; with no failed job: "without a result"', () => {
    branch('admin/work', 'src/x.ts', 'export const x = 2;\n');
    const failed = check({ NO_RESULT: 'jobs' });
    expect(failed.status, failed.stdout + failed.stderr).toBe(5);
    expect(failed.stderr).toContain('src/big.ts is 602 lines, limit 600');
    expect(failed.stderr).not.toContain('without a result');
    execFileSync('sleep', ['1.1']); // a tag's name ends in the second it was made
    expect(check({ NO_RESULT: 'none' }).stderr).toContain('without a result');
  });
});
