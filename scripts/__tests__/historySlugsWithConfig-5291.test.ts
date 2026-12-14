/**
 * CIV-5291 (#2361): the History rebuild skips an agency whose config was removed (southportlandme, merged into portlandme)
 * with a message, instead of its fetch failing the whole batch with ENOENT.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, '../../.github/scripts/history-slugs-with-config.sh');
const WORKFLOW = readFileSync(join(import.meta.dirname, '../../.github/workflows/history-rebuild.yml'), 'utf8');

function run(slugs: string[], have: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'civ-5291-'));
  mkdirSync(join(dir, 'agencies'));
  for (const s of have) writeFileSync(join(dir, 'agencies', `${s}.json`), '{}');
  return spawnSync('bash', [SCRIPT, ...slugs], { env: { ...process.env, CONFIG_DIR: join(dir, 'agencies') }, encoding: 'utf8' });
}

describe('History rebuild agency list (CIV-5291)', () => {
  it('drops an agency with no config, with a warning, and keeps the rest in order', () => {
    const r = run(['mbta', 'southportlandme', 'portlandme'], ['mbta', 'portlandme']);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('mbta portlandme');
    expect(r.stderr).toContain('SKIPPED: southportlandme has no');
  });

  it('fails when no agency in the list has a config', () => {
    const r = run(['southportlandme'], ['mbta']);
    expect(r.status).not.toBe(0);
    expect(r.stdout.trim()).toBe('');
  });

  it('both jobs filter the list after checkout', () => {
    expect(WORKFLOW.match(/history-slugs-with-config\.sh \$LIST/g)).toHaveLength(2);
  });
});
