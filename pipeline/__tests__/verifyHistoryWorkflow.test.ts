import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('verify history workflow: a publish is main-only, queued with data releases, and bad inputs fail at once', () => {
  const workflow = readFileSync(resolve('.github/workflows/verify-history.yml'), 'utf8');

  it('joins the data-release queue only for a publish; any other run takes a group of its own', () => {
    expect(workflow).toContain("group: ${{ (inputs.publish && inputs.v2) && 'atlas-data-release' || format('verify-history-{0}', github.run_id) }}");
    expect(workflow).toContain('cancel-in-progress: false');
  });

  it('checks the inputs before any expensive step, and refuses a publish that is not the tip of main', () => {
    const check = workflow.indexOf('- name: Check the inputs');
    expect(check).toBeGreaterThanOrEqual(0);
    expect(check).toBeLessThan(workflow.indexOf('actions/setup-node'));
    expect(check).toBeLessThan(workflow.indexOf('- name: Type Check'));
    const step = workflow.slice(check, workflow.indexOf('actions/setup-node'));
    // publish without v2 used to run typecheck and tests, then publish nothing and go green.
    expect(step).toContain('publish needs v2');
    // dry_run with publish used to write anyway, because the dry-run step required !publish.
    expect(step).toContain('publish and dry_run cannot be combined');
    expect(step).toContain('git fetch --no-tags --depth=1 origin main');
    expect(step).toContain('[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ]');
    expect(step).toContain('Refusing to publish');
  });

  it('still publishes the real build from publish with v2', () => {
    expect(workflow).toContain("if: ${{ inputs.publish && inputs.v2 }}\n        run: npm run build-history");
  });
});
