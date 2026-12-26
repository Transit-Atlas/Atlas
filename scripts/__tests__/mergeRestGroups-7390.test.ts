import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// CIV-7390: after a branch was left out, the rest were checked again only on the groups that had failed. If A adds
// something only C uses and C is dropped, nothing caught it. This runs the workflow's own "Check the rest together"
// step with a stand-in merge-check-cloud.sh that notes which groups merge-batch-lib.sh would run.
const wf = readFileSync('.github/workflows/merge-check-tag.yml', 'utf8');
const groups = wf.match(/group: \[([a-z, ]+)\]/)![1].split(', ');
const block = wf.split('- name: Check the rest together\n')[1].split('run: |\n')[1].split('\n      - name:')[0];
const step = block.split('\n').map(line => line.slice(10)).join('\n');

const dirs: string[] = [];
afterAll(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

function together(failedGroups: string, alone: string[], groupResults: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'merge-rest-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'alone'));
  mkdirSync(join(dir, 'groups'));
  groupResults.forEach((text, i) => writeFileSync(join(dir, 'groups', `${groups[i]}.txt`), text));
  mkdirSync(join(dir, 'scripts/ops'), { recursive: true });
  writeFileSync(join(dir, 'tag-message.txt'), alone.map((_, i) => `merge=${'0'.repeat(40)} b${i} CIV-${i}\n`).join(''));
  alone.forEach((verdict, i) => writeFileSync(join(dir, 'alone', `alone-${i}.txt`), `${verdict}\n`));
  writeFileSync(join(dir, 'scripts/ops/merge-check-cloud.sh'), [
    `eval "$(grep '^group_on()' '${resolve('scripts/ops/merge-batch-lib.sh')}')"`,
    `for g in ${groups.join(' ')}; do group_on "$g" && echo "$g"; done > "$RUNNER_TEMP/ran.txt"`,
    'echo "$MERGE_ONLY" > "$RUNNER_TEMP/only.txt"; echo "pass 0" > "$2"',
  ].join('\n'));
  const r = spawnSync('bash', ['-e', '-c', step], {
    cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH!, RUNNER_TEMP: dir, STOP: '', FAILED_GROUPS: failedGroups },
  });
  expect(r.status, r.stdout + r.stderr).toBe(0);
  const read = (name: string) => readFileSync(join(dir, name), 'utf8').trim();
  return { ran: read('ran.txt').split('\n').filter(Boolean), only: read('only.txt'), result: read('result/result.txt').split('\n') };
}

describe('the branches left after one is dropped are checked on every group (CIV-7390)', () => {
  it('one group failed and a branch fails it alone: the rest run all four', () => {
    expect(groups).toHaveLength(4);
    expect(together('tests', ['ok', 'fail vitest'])).toMatchObject({ ran: groups, only: '0' });
  });

  it('every branch passes alone but the batch failed: all four again, ready for the bisect', () => {
    expect(together('static', ['ok', 'ok']).ran).toEqual(groups);
  });

  it('a fault in Atlas-Internal the groups met is in the result once, and no branch is failed for it (CIV-7623)', () => {
    const fault = 'internal ruleScope: rules-a.md:9';
    expect(together('', ['ok'], [`ok\n${fault}\n`, `ok\n${fault}\n`]).result).toEqual(['pass 0', fault]);
    expect(together('static', [`ok\n${fault}`, 'fail lint'], ['fail lint']).result).toEqual(['pass 0', 'fail 1 lint', fault]);
  });

  it('nothing failed: only merged for the tree line', () => {
    expect(together('', ['ok', 'ok']).ran).toEqual([]);
  });
});
