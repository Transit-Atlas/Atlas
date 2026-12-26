import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('weekly refresh workflow contract', () => {
  it('persists feed metadata before the PMTiles gates run', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    const refresh = workflow.indexOf('      - name: Refresh agency feeds');
    const persist = workflow.indexOf('      - name: Open or update refresh pull request');
    const build = workflow.indexOf('      - name: Rebuild PMTiles vector tiles');
    const verify = workflow.indexOf('      - name: Verify PMTiles coverage');

    expect(refresh).toBeGreaterThanOrEqual(0);
    expect(persist).toBeGreaterThan(refresh);
    expect(build).toBeGreaterThan(persist);
    expect(verify).toBeGreaterThan(build);
    expect(workflow).not.toContain('      - name: Commit updated files if changed');
  });

  it('restores the refreshed files the pull request step resets, before PMTiles', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    const persist = workflow.indexOf('      - name: Open or update refresh pull request');
    const restore = workflow.indexOf('      - name: Restore refreshed files after the pull request step');
    const build = workflow.indexOf('      - name: Rebuild PMTiles vector tiles');
    expect(restore).toBeGreaterThan(persist);
    expect(build).toBeGreaterThan(restore);
    expect(workflow).toMatch(/id: refresh-pr\n\s+uses: peter-evans\/create-pull-request@/);
    expect(workflow).toContain('${{ steps.snapshot.outputs.tree }}');
    expect(workflow).toContain('git checkout "$SNAPSHOT_TREE" -- .');
  });

  it('publishes even when the refresh pull request fails, then fails the run with the files saved (CIV-4967)', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    const steps = workflow.split('\n      - name: ');
    const step = (name: string) => steps.find(s => s.startsWith(name)) ?? '';
    const pr = step('Open or update refresh pull request');
    expect(pr).toContain('continue-on-error: true');
    const snapshot = workflow.indexOf('      - name: Keep the refreshed files');
    expect(snapshot).toBeGreaterThan(0);
    expect(snapshot).toBeLessThan(workflow.indexOf('      - name: Open or update refresh pull request'));
    // Nothing from the pull request step decides whether the release is built or published.
    const publishIdx = steps.findIndex(s => s.startsWith('Publish verified data release'));
    const restoreIdx = steps.findIndex(s => s.startsWith('Restore refreshed files after the pull request step'));
    for (const s of steps.slice(restoreIdx, publishIdx + 1)) {
      if (s.startsWith('Run CI on the refresh branch') || s.startsWith('Auto-merge refresh pull request')) continue;
      if (s.startsWith('Keep the built release when')) continue; // CIV-7610: only after a broken upload, to name the pull request's commit in its error
      expect(s, s.split('\n')[0]).not.toContain('steps.refresh-pr.');
    }
    const fail = step('Fail the run when the refresh pull request didn\'t open');
    expect(fail).toContain("steps.refresh-pr.outcome == 'failure'");
    expect(fail).toContain('exit 1');
    expect(workflow.indexOf('Fail the run when the refresh pull request')).toBeGreaterThan(workflow.indexOf('      - name: Publish verified data release'));
    expect(step('Upload the refreshed files')).toContain("steps.refresh-pr.outcome == 'failure'");
  });

  it('regenerates the uncommitted index after restoring files the pull request step reset (#1864)', () => {
    // The index and catalogs aren't committed (CIV-2975). create-pull-request's branch switches rewrite them from
    // main's config, so a restore that puts back only config leaves the tiles and publish gate on old expiries.
    for (const file of ['refresh-feeds.yml', 'rebuild-release.yml']) {
      const workflow = readFileSync(resolve(`.github/workflows/${file}`), 'utf8');
      const restores = workflow.split('\n      - name: ').filter(step => /git checkout "\$\w+" -- \./.test(step));
      expect(restores.length, file).toBeGreaterThan(0);
      for (const step of restores) {
        expect(step.indexOf('npm run build:agency-data'), `${file}: ${step.split('\n')[0]}`)
          .toBeGreaterThan(step.search(/git checkout "\$\w+" -- \./));
      }
    }
  });

  it('publishes the release pointer exactly once, after every derived artifact', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    const publishSteps = workflow.split('      - name: Publish verified data release').length - 1;
    expect(publishSteps).toBe(1);
    const publish = workflow.indexOf('      - name: Publish verified data release');
    for (const step of ['Rebuild PMTiles vector tiles', 'Verify PMTiles coverage', 'Rebuild history config']) {
      expect(publish).toBeGreaterThan(workflow.indexOf(`      - name: ${step}`));
    }
  });

  it('never runs two releases at once and cannot hang forever', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    // CIV-4139: a write run (the Monday one included) queues on atlas-data-release; a no-write run publishes nothing, so it
    // gets a group of its own run (ref and run id) and never holds up a release or replaces another no-write run.
    expect(workflow).toContain("concurrency:\n  group: ${{ inputs.mode == 'write' && 'atlas-data-release' || format('refresh-no-write-{0}-{1}', github.ref, github.run_id) }}\n  cancel-in-progress: false\n");
    expect(workflow).toMatch(/^    timeout-minutes: \d+$/m);
  });

  it('rebuild-release queues only its publish job with the refresh; dry runs never cancel each other (#1704)', () => {
    const workflow = readFileSync(resolve('.github/workflows/rebuild-release.yml'), 'utf8');
    expect(workflow).not.toMatch(/^concurrency:/m);
    // The publish job's own lines: those after "  publish:" up to the next line indented less than 4 spaces (blank lines
    // stay inside). Read line by line, not by one regex, which could backtrack exponentially (code scanning alert 56).
    const lines = workflow.split('\n');
    const start = lines.indexOf('  publish:');
    expect(start).toBeGreaterThanOrEqual(0);
    const after = lines.slice(start + 1);
    const end = after.findIndex(line => line.trim() !== '' && !line.startsWith('    '));
    const publishJob = end < 0 ? after : after.slice(0, end);
    const at = publishJob.indexOf('    concurrency:');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(publishJob.slice(at, at + 3)).toEqual(['    concurrency:', '      group: atlas-data-release', '      cancel-in-progress: false']);
    expect(workflow.match(/group: atlas-data-release/g)).toHaveLength(1);
  });

  it('passes reviewed release-gate overrides to both the refresh and publish steps', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    expect(workflow).toMatch(/workflow_dispatch:[\s\S]*\n      allow:\n/);
    const refresh = workflow.slice(workflow.indexOf('      - name: Refresh agency feeds'), workflow.indexOf('      - name: Open or update refresh pull request'));
    const publish = workflow.slice(workflow.indexOf('      - name: Publish verified data release'));
    for (const step of [refresh, publish]) {
      expect(step).toContain('ALLOW_INPUT: ${{ inputs.allow }}');
      expect(step).toContain('--allow "$pair"');
    }
    expect(publish).toContain('npm run publish-data-release -- "${allow_args[@]}"');
  });

  it('gives the check before the upload the same reviewed holds as publish, in both workflows (CIV-7610)', () => {
    for (const [file, publishStep] of [['refresh-feeds.yml', 'Publish verified data release'], ['rebuild-release.yml', 'Publish the verified data release']] as const) {
      const steps = readFileSync(resolve('.github/workflows', file), 'utf8').split('\n      - name: ');
      const build = steps.filter(step => /npm run build-pmtiles -- --build-only /.test(step));
      expect(build, file).toHaveLength(1);
      for (const step of [build[0], steps.find(s => s.startsWith(publishStep))!]) {
        expect(step, `${file}: ${step.split('\n')[0]}`).toContain('for pair in $ALLOW_INPUT');
        expect(step).toContain('allow_args+=(--allow "$pair")');
        expect(step).toMatch(/npm run (build-pmtiles|publish-data-release) -- .*"\$\{allow_args\[@\]\}"/);
      }
    }
  });

  it('regenerates agency pages only after the release is published, via an auto-merging PR limited to those files', () => {
    const workflow = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    const publish = workflow.indexOf('      - name: Publish verified data release');
    const pr = workflow.indexOf('      - name: Open agency pages pull request');
    const merge = workflow.indexOf('      - name: Auto-merge agency pages pull request once checks pass');
    expect(pr).toBeGreaterThan(publish);
    expect(merge).toBeGreaterThan(pr);
    const prStep = workflow.slice(pr, merge);
    expect(prStep).toContain('shared/data/agency-pages.json');
    expect(prStep).toContain('shared/data/agency-page-slugs.json');
    expect(prStep).toContain('Regenerate agency pages for release-');
    expect(prStep).not.toMatch(/push-to-fork|signoff/);
    expect(workflow.slice(merge)).toContain('gh pr merge');
    const ci = workflow.indexOf('      - name: Run CI on the agency pages branch');
    expect(ci).toBeGreaterThan(pr);
    expect(ci).toBeLessThan(merge);
    expect(workflow).toContain('gh workflow run ci.yml --ref automation/agency-pages');
    expect(workflow).toMatch(/^      actions: write$/m);
    expect(workflow).not.toContain('ATLAS_BOT_TOKEN');
    expect(readFileSync(resolve('.github/workflows/ci.yml'), 'utf8')).toMatch(/^  workflow_dispatch:/m);
    // The generator runs inside publish-data-release, after the pointer moves.
    const publishSrc = readFileSync(resolve('pipeline/publish-data-release.ts'), 'utf8');
    expect(publishSrc.indexOf('build-agency-page-summaries.ts')).toBeGreaterThan(publishSrc.indexOf('Published Atlas data release'));
  });
});

// Run 49171304509 (2026-12-13): the TTC refresh ran out of Node's default ~4 GB heap. The refresh step gets 8 GB, as the
// PMTiles step does, and reports its peak memory.
describe('the refresh step has room for TTC (heap)', () => {
  it('sets a 12 GB heap (CIV-5544: TTC peaked at 6.8 of 8 GB) and reports peak memory', () => {
    const wf = readFileSync('.github/workflows/refresh-feeds.yml', 'utf8');
    const step = wf.slice(wf.indexOf('- name: Refresh agency feeds'), wf.indexOf('\n      - name:', wf.indexOf('- name: Refresh agency feeds') + 10));
    expect(step).toContain('NODE_OPTIONS: --max-old-space-size=12288');
    expect(step).toMatch(/scripts\/ci\/peak-memory\.sh "Refresh" npm run refresh/);
  });
});

// CIV-5544: a full rebuild's PMTiles build peaked at 7,653 MB of the 8 GB heap; every build-pmtiles step gets 12 GB.
describe('every PMTiles build step has a 12 GB heap (CIV-5544)', () => {
  const steps = (file: string) => {
    const wf = readFileSync(file, 'utf8');
    return wf.split('\n      - name: ').filter(step => /npm run build-pmtiles(?! -- --upload-built)/.test(step));
  };
  it.each(['.github/workflows/refresh-feeds.yml', '.github/workflows/rebuild-release.yml'])('%s', file => {
    const found = steps(file);
    expect(found.length).toBeGreaterThan(0);
    for (const step of found) expect(step).toContain('NODE_OPTIONS: --max-old-space-size=12288');
  });
});

// CIV-5544: the wrapper warns on the run page past 75% of the heap limit, so growth shows before a failure.
describe('peak-memory.sh warns before the heap runs out (CIV-5544)', () => {
  const run = (kb: number, limit: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'peak-'));
    const fakeTime = join(dir, 'time');
    writeFileSync(fakeTime, `#!/bin/bash\nif [ "$1" = "-v" ] && [ "$2" = "true" ]; then exit 0; fi\nshift; out=$2; shift 2; "$@"; code=$?; echo "Maximum resident set size (kbytes): ${kb}" > "$out"; exit $code\n`);
    chmodSync(fakeTime, 0o755);
    const script = readFileSync('scripts/ci/peak-memory.sh', 'utf8').replaceAll('/usr/bin/time', fakeTime);
    const path = join(dir, 'peak.sh');
    writeFileSync(path, script);
    chmodSync(path, 0o755);
    return execFileSync('bash', [path, 'Refresh', 'true'], { env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${limit}`, GITHUB_STEP_SUMMARY: '' }, encoding: 'utf8' });
  };
  it('warns over 75% of the limit', () => {
    expect(run(7 * 1024 * 1024, '8192')).toMatch(/::warning::Refresh peaked at 7168 MB, over 75% of its 8192 MB heap limit/);
  });
  it('stays quiet under it', () => {
    expect(run(5 * 1024 * 1024, '8192')).not.toMatch(/::warning::/);
  });
});
