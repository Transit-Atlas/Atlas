// A tag workflow's cleanup (.github/actions/delete-tag-if-unchanged) deletes its tag only when the ref still peels
// to the commit that run started for. Pushing the same tag again replaces the earlier run and cancels it; deleting
// by name deleted the newer run's tag, so its tag lookup 404'd and it failed with no result.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
type Step = { name?: string; uses?: string; with?: Record<string, string> };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };
const action = load(readFileSync(join(ROOT, '.github/actions/delete-tag-if-unchanged/action.yml'), 'utf8')) as { runs: { steps: { run?: string }[] } };
const script = action.runs.steps.find(s => s.run)?.run ?? '';

const SHA = 'a'.repeat(40);
const NEWER = 'b'.repeat(40);
const TAG_OBJECT = 'c'.repeat(40);

const FAKE_GH = `#!/bin/bash
endpoint=""
query=""
method="GET"
prev=""
for arg in "$@"; do
  if [ "$prev" = "-q" ]; then query="$arg"; fi
  if [ "$prev" = "-X" ]; then method="$arg"; fi
  case "$arg" in repos/*) endpoint="$arg" ;; esac
  prev="$arg"
done
if [ "$method" = "DELETE" ]; then
  printf '%s\\n' "$endpoint" >> "$FAKE_DELETE_LOG"
  if [ -n "$FAKE_DELETE_ERROR" ]; then printf '%s\\n' "$FAKE_DELETE_ERROR" >&2; exit 1; fi
  exit 0
fi
case "$endpoint" in
  *"/git/ref/tags/"*)
    if [ -n "$FAKE_REF_ERROR" ]; then printf '%s\\n' "$FAKE_REF_ERROR" >&2; exit 1; fi
    if [ "$query" = ".object.type" ]; then printf '%s\\n' "$FAKE_REF_TYPE"; else printf '%s\\n' "$FAKE_REF_SHA"; fi ;;
  *"/git/tags/"*)
    if [ "$query" = ".object.type" ]; then printf '%s\\n' "$FAKE_TAG_TYPE"; else printf '%s\\n' "$FAKE_TAG_SHA"; fi ;;
esac
`;

/** Runs the shared step's script with a stand-in gh whose ref/tag answers come from `env`. */
function runDelete(env: Record<string, string>, tag = 'dryrun/civ-1', prefix = 'dryrun/'): { code: number; output: string; deleted: string; deletes: string } {
  const dir = mkdtempSync(join(tmpdir(), 'tagdelete-'));
  try {
    const bin = join(dir, 'bin');
    execFileSync('mkdir', ['-p', bin]);
    writeFileSync(join(bin, 'gh'), FAKE_GH);
    chmodSync(join(bin, 'gh'), 0o755);
    const outputFile = join(dir, 'github-output.txt');
    writeFileSync(outputFile, '');
    const deleteLog = join(dir, 'deletes.txt');
    const r = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GH_TOKEN: 'fake',
        GITHUB_REPOSITORY: 'me/repo',
        GITHUB_OUTPUT: outputFile,
        FAKE_DELETE_LOG: deleteLog,
        TAG: tag,
        TAG_PREFIX: prefix,
        EXPECTED_SHA: SHA,
        ...env,
      },
    });
    return {
      code: r.status ?? 1,
      output: `${r.stdout}${r.stderr}`,
      deleted: readFileSync(outputFile, 'utf8').match(/^deleted=(.*)$/m)?.[1] ?? '',
      deletes: existsSync(deleteLog) ? readFileSync(deleteLog, 'utf8') : '',
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const lightweight = { FAKE_REF_TYPE: 'commit', FAKE_REF_SHA: SHA };
const annotated = (sha: string) => ({ FAKE_REF_TYPE: 'tag', FAKE_REF_SHA: TAG_OBJECT, FAKE_TAG_TYPE: 'commit', FAKE_TAG_SHA: sha });

describe('delete-tag-if-unchanged deletes the tag only if it still points at this run', () => {
  it('deletes a lightweight tag still at this run\u2019s commit', () => {
    const r = runDelete(lightweight);
    expect(r.code).toBe(0);
    expect(r.deletes).toBe('repos/me/repo/git/refs/tags/dryrun/civ-1\n');
    expect(r.deleted).toBe('true');
  });

  it('peels an annotated tag to its commit before deciding', () => {
    const r = runDelete(annotated(SHA));
    expect(r.code).toBe(0);
    expect(r.deletes).toContain('git/refs/tags/dryrun/civ-1');
    expect(r.deleted).toBe('true');
  });

  it('leaves the tag alone when a newer run has moved it to a new commit', () => {
    const r = runDelete(annotated(NEWER));
    expect(r.code).toBe(0);
    expect(r.deletes).toBe('');
    expect(r.deleted).toBe('false');
    expect(r.output).toMatch(/left alone/);
  });

  it('treats an already-gone tag as done, not a failure', () => {
    const r = runDelete({ FAKE_REF_ERROR: 'gh: Not Found (HTTP 404)' });
    expect(r.code).toBe(0);
    expect(r.deletes).toBe('');
    expect(r.deleted).toBe('false');
  });

  it('fails a lookup error that is not a missing tag', () => {
    const r = runDelete({ FAKE_REF_ERROR: 'gh: boom (HTTP 500)' });
    expect(r.code).toBe(1);
    expect(r.deletes).toBe('');
  });

  it('refuses a tag outside this workflow\u2019s prefix', () => {
    const r = runDelete(lightweight, 'check/civ-1');
    expect(r.code).toBe(1);
    expect(r.deletes).toBe('');
  });
});

describe('every tag workflow cleans up through the shared step', () => {
  it.each([
    ['dryrun-tag.yml', 'dryrun/'],
    ['batch-check.yml', 'batch/'],
    ['worker-check-tag.yml', 'wcheck/'],
    ['merge-check-tag.yml', 'check/'],
  ])('%s deletes its tag through delete-tag-if-unchanged, guarded by github.sha', (file, prefix) => {
    const yml = load(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as Workflow;
    const steps = Object.values(yml.jobs ?? {}).flatMap(j => j.steps ?? []);
    const cleanup = steps.filter(s => s.uses === './.github/actions/delete-tag-if-unchanged');
    expect(cleanup, file).toHaveLength(1);
    expect(cleanup[0].with!.tag).toBe('${{ github.ref_name }}');
    expect(cleanup[0].with!['tag-prefix'], file).toBe(prefix);
    expect(cleanup[0].with!.sha, file).toBe('${{ github.sha }}');
    expect(readFileSync(join(ROOT, '.github/workflows', file), 'utf8'), file).not.toMatch(/git\/refs\/tags\/.*DELETE|DELETE.*refs\/tags/);
  });

  it('checks the tag\u2019s commit before deleting, never by name alone', () => {
    expect(script.indexOf('EXPECTED_SHA')).toBeLessThan(script.indexOf('-X DELETE'));
    expect(script).toMatch(/while \[ "\$object_type" = "tag" \]/);
  });
});
