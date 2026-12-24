import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5465 (CIV-5454 logging review, gap 8): each call row keeps its answer size, whether it was a cold start and the
// colo that answered, and the admin log returns them with release and client so the weekly review can read them.
describe('call rows carry size, cold start and colo (CIV-5465)', () => {
  const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  it('both inserts write the three columns, and a migration adds them', () => {
    expect(index).toContain("'server_version', 'result_chars', 'cold', 'colo', 'internal_check', 'token_via'];");
    expect(index.match(/text\.length, run\.cold, run\.colo, run\.check, run\.via\)\.run\(\)/g)).toHaveLength(2);
    const migration = readFileSync(new URL('../migrations/0010_call_size_cold_colo.sql', import.meta.url), 'utf8');
    for (const col of ['result_chars INTEGER', 'cold INTEGER', 'colo TEXT']) expect(migration).toContain(`ALTER TABLE calls ADD COLUMN ${col}`);
  });
  it('the admin log returns them with release and client, and pages back with before=', () => {
    expect(index).toContain('ok, bad_input, result, ms, release_id, client_name, client_version, server_version, result_chars, cold, colo FROM calls');
    expect(index).toContain("' AND id < ?'");
  });
});
