import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// CIV-7623: a rule pushed to Atlas-Internal with a badly written Scope: line turned back five branches that hadn't touched
// it. These run merge-batch-lib.sh's own run() on a real little repo: main, then a branch merged on top. The stand-in for
// vitest prints, in vitest's own format, whatever "faults" file is in the folder it runs in, so main and the merge can differ.
const LIB = resolve('scripts/ops/merge-batch-lib.sh');
const RULE = 'scripts/__tests__/ruleScope-7185.test.ts';
const OTHER = 'scripts/__tests__/other.test.ts';
const dirs: string[] = [];
afterAll(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

type Fault = [file: string, found: string];
const vitest = (faults: Fault[], count = faults.length) => [
  ...faults.flatMap(([file, found]) => [` FAIL  |node| ${file} > rules > each has its line`, 'AssertionError: expected [ Array(1) ] to deeply equal []', '',
    '- Expected', '+ Received', '', '- []', '+ [', `+   "${found}",`, '+ ]', '', ` ❯ ${file}:36:149`, '    36|  expect(wrong)', '']),
  ' Test Files  1 failed (1)', `      Tests  ${count} failed | 3 passed (${count + 3})`, '',
].join('\n');

function merged(main: string, branch: string, opts: { cloud?: boolean; touch?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'internal-fault-'));
  dirs.push(dir);
  const repo = join(dir, 'repo');
  mkdirSync(join(repo, 'scripts/ci'), { recursive: true });
  mkdirSync(join(repo, 'scripts/__tests__'), { recursive: true });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  const commit = () => { git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--allow-empty', '-m', 'x'); };
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'scripts/ci/internal-repo-tests.txt'), `# reads Atlas-Internal\n${RULE}\n`);
  writeFileSync(join(repo, RULE), 'one\n');
  writeFileSync(join(repo, 'faults'), main);
  commit();
  const before = git('rev-parse', 'HEAD');
  git('switch', '-q', '--detach');
  writeFileSync(join(repo, 'faults'), branch);
  writeFileSync(join(repo, 'new.ts'), 'x\n');
  if (opts.touch) writeFileSync(join(repo, opts.touch), `two\n${opts.touch.endsWith('.txt') ? `${OTHER}\n` : ''}`);
  commit();
  const head = git('rev-parse', 'HEAD');
  writeFileSync(join(dir, 'runner'), `#!/bin/bash\necho "$*" >> '${dir}/calls'\n[ -s faults ] || exit 0\ncat faults; exit 1\n`);
  chmodSync(join(dir, 'runner'), 0o755);
  const script = `. '${LIB}'; before=${before}; ${opts.cloud === false ? '' : 'CHECK_INTERNAL_FAULTS=1;'} run '${dir}/runner' vitest run all; echo "status=$?"; internal_lines`;
  const r = spawnSync('bash', ['-c', script], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH!, TMPDIR: dir } });
  expect(git('rev-parse', 'HEAD'), 'the merge is checked out again').toBe(head);
  return { out: r.stdout + r.stderr, calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') };
}

const BAD = 'rules-a.md:9 needs all four parts';

describe('a fault already in Atlas-Internal turns no branch back (CIV-7623)', () => {
  it('passes when main fails the same way, and names the test and what it found', () => {
    const r = merged(vitest([[RULE, BAD]]), vitest([[RULE, BAD]]));
    expect(r.calls).toEqual(['vitest run all', `vitest run ${RULE}`]);
    expect(r.out).toContain('status=0');
    expect(r.out).toMatch(/^internal \|node\| scripts\/__tests__\/ruleScope-7185\.test\.ts > rules > each has its line: "rules-a\.md:9 needs all four parts",$/m);
  });

  const fails: [string, string, string, Parameters<typeof merged>[2]?][] = [
    ['main passes: the branch broke it', '', vitest([[RULE, BAD]])],
    ['the branch adds a second fault to the same test', vitest([[RULE, BAD]]), vitest([[RULE, 'rules-b.md:2 has no Scope: line']])],
    ['another test fails beside it', vitest([[RULE, BAD]]), vitest([[RULE, BAD], [OTHER, 'x']])],
    ['a test that does not read Atlas-Internal, even when main fails it too', vitest([[OTHER, BAD]]), vitest([[OTHER, BAD]])],
    ['the branch adds that test to the list itself', vitest([[OTHER, BAD]]), vitest([[OTHER, BAD]]), { touch: 'scripts/ci/internal-repo-tests.txt' }],
    ['the branch changes the failing test', vitest([[RULE, BAD]]), vitest([[RULE, BAD]]), { touch: RULE }],
    ['the log does not show every failed test', vitest([[RULE, BAD]], 2), vitest([[RULE, BAD]], 2)],
    ['a suite did not load', `${vitest([[RULE, BAD]])}\n Failed Suites 1 `, `${vitest([[RULE, BAD]])}\n Failed Suites 1 `],
    ['on the Mac, whose checkout is never switched', vitest([[RULE, BAD]]), vitest([[RULE, BAD]]), { cloud: false }],
  ];
  it.each(fails)('still fails: %s', (_, main, branch, opts) => {
    const r = merged(main, branch, opts);
    expect(r.out).toContain('status=1');
    expect(r.out).not.toMatch(/^internal /m);
  });

  it('the cloud check asks for it, the related tests get it too, and it is never handed to the tests it runs', () => {
    const cloud = readFileSync('scripts/ops/merge-check-cloud.sh', 'utf8');
    expect(cloud).toMatch(/^CHECK_INTERNAL_FAULTS=1$/m);
    expect(cloud.match(/^ *internal_lines >> "\$result"$/gm)).toHaveLength(2);
    expect(readFileSync(LIB, 'utf8')).toContain('internal_fault "$checks" "$out"');
  });

  it('merge-ready and the worker check both print it', () => {
    for (const f of ['merge-ready.sh', 'worker-merge-check.sh']) expect(readFileSync(`scripts/ops/${f}`, 'utf8')).toMatch(/internal\) echo "FIX IN ATLAS-INTERNAL/);
  });
});
