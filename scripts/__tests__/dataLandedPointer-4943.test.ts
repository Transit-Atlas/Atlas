import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPointer, releaseProblem } from '../../.github/scripts/check-data-landed.mjs';

// CIV-4943: GitHub runners get HTTP 403 from the public data URL (CIV-3971), so the daily landed check failed every day
// with "could not be read". The workflow now reads the pointer through the R2 API into a file the check reads.
describe('readPointer (CIV-4943)', () => {
  const pointer = { releaseId: 'release-mxg3fst5', generatedAt: '2026-12-09T13:30:00Z' };
  const noFetch = (() => { throw new Error('fetched'); }) as unknown as typeof fetch;

  it('reads the file the workflow wrote through the R2 API, without fetching', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'c4943-')), 'release.json');
    writeFileSync(file, JSON.stringify(pointer));
    expect(await readPointer(file, undefined, noFetch)).toEqual({ pointer, error: null });
  });

  it('falls back to the public URL when there is no file, and names an HTTP refusal', async () => {
    const refused = (async () => ({ ok: false, status: 403 })) as unknown as typeof fetch;
    const r = await readPointer('/nonexistent/release.json', 'https://data.example', refused);
    expect(r).toEqual({ pointer: null, error: 'HTTP 403 from the public URL' });
    expect(releaseProblem(r.pointer, Date.parse('2026-12-09T14:00:00Z'), r.error)).toMatch(/could not be read \(HTTP 403/);
  });

  it('the workflow reads the pointer through the R2 API and hands both checks the file', () => {
    const wf = readFileSync(join(__dirname, '../../.github/workflows/data-landed-check.yml'), 'utf8');
    expect(wf).toMatch(/r2Get\('atlas\/release\.json'\)/);
    expect(wf.match(/RELEASE_POINTER_FILE: \$\{\{ runner\.temp \}\}\/release\.json/g)).toHaveLength(2);
  });
});
