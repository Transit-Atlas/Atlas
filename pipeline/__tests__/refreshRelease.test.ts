import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// CIV-7610: the publish refuses a release without the MCP files, which only the workflows build, so this stops before it sends anything.
const run = (...args: string[]) => spawnSync('npx', ['tsx', 'pipeline/refresh-release.ts', ...args], { encoding: 'utf8' });

describe('refresh-release', () => {
  it('sends nothing and gives the cloud command, with what was asked for', () => {
    const r = run('sct', 'translink', '--force', '--allow', 'sct:drop', '--allow=translink:drop', '--wrong-service', 'CIV-7604', '--allow-drop');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Nothing was sent');
    expect(r.stderr).toContain('gh workflow run refresh-feeds.yml -f mode=write -f agencies="sct translink" -f force="true" -f allow="sct:drop translink:drop" -f wrong_service="CIV-7604"');
    expect(r.stderr).toContain('no option for --allow-drop');
  });
});
