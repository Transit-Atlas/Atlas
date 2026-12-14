import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PutResult } from '../historyV2.js';
import { runUpload, type Remote } from '../history-v2-upload.js';
import { checkRereadReplacement, sameSidecar } from '../historyV2Replace.js';

// CIV-4374 (history-rebuild write run 49195334925): cta's 20261231 sidecar was already re-read under the main-stretch
// rule (2026-12-11), so the check refused it ("already read") and the whole write stopped. An already re-read file is
// now a SKIP when its published values equal the rebuild's, and stays a CONFLICT that stops the run when they differ.
const ENV_ON = { ATLAS_HISTORY_V2: '1' };
const KEY = 'history-v2/cta/20261231.json';
const OTHER = 'history-v2/cta/20250531.json';

const quality = { holiday: false, reason: 'r', tripsOnRef: 100, medianTrips: 100, pickedBy: 'vote', weekStart: '20261102' };
const sidecar = (periodKey: string, routes: Record<string, unknown>, reading = true) => ({
  version: 2, slug: 'cta', periodKey, refDate: '20261104', routes, refDateQuality: quality, feedSha256: 'abc',
  ...(reading ? { reading: 'mainStretch' } : {}),
});
const routes = { 1: { rep: { h: 10 }, noTripPeriods: ['late'] }, 2: { rep: { h: 8 } } };

class FakeRemote implements Remote {
  store = new Map<string, string>();
  overwritten: string[] = [];
  peek = async (key: string) => this.store.get(key) ?? null;
  sink = {
    put: async (key: string, body: string): Promise<PutResult> => {
      const ex = this.store.get(key);
      if (ex != null) return ex === body ? 'unchanged' : 'conflict';
      this.store.set(key, body);
      return 'written';
    },
  };
  overwrite = async (key: string, body: string) => { this.overwritten.push(key); this.store.set(key, body); };
}

/** The rebuilt 20261231 (and an older period still read the old way) on disk; the published files in the remote. */
function setup(published20261231: string) {
  const dir = mkdtempSync(join(tmpdir(), 'hist-4374-'));
  mkdirSync(join(dir, 'history-v2', 'cta'), { recursive: true });
  writeFileSync(join(dir, 'history-v2', 'cta', '20261231.json'), JSON.stringify(sidecar('20261231', routes)));
  writeFileSync(join(dir, 'history-v2', 'cta', '20250531.json'), JSON.stringify(sidecar('20250531', routes)));
  const r = new FakeRemote();
  r.store.set(KEY, published20261231);
  r.store.set(OTHER, JSON.stringify(sidecar('20250531', { 1: { rep: { h: 12 } } }, false)));
  return { dir, r };
}

async function upload(dir: string, r: FakeRemote, write: boolean) {
  const lines: string[] = [];
  const code = await runUpload({ log: l => lines.push(l), argv: ['--slug', 'cta', '--dir', dir, '--replace-approved', 'CIV-4374', ...(write ? ['--write'] : [])], env: ENV_ON, makeRemote: async () => r });
  return { code, out: lines.join('\n') };
}

describe('an already re-read sidecar equal to the rebuild is skipped (CIV-4374)', () => {
  // Same values, different key order (published reading first): not byte-identical, so not 'identical'.
  const { reading, ...rest } = sidecar('20261231', routes);
  const sameValues = JSON.stringify({ reading, ...rest });

  it('the check gives a typed refusal, and sameSidecar compares every value with no field ignored', () => {
    const rebuilt = JSON.stringify(sidecar('20261231', routes));
    expect(checkRereadReplacement(sameValues, rebuilt)).toMatchObject({ ok: false, refusal: 'already-read' });
    expect(sameSidecar(sameValues, rebuilt)).toBe(true);
    expect(sameSidecar(JSON.stringify(sidecar('20261231', { ...routes, 1: { rep: { h: 10 } } })), rebuilt)).toBe(false);
    expect(sameSidecar(JSON.stringify({ ...sidecar('20261231', routes), feedSha256: 'def' }), rebuilt)).toBe(false);
    expect(sameSidecar('not json', rebuilt)).toBe(false);
  });

  it('equal: SKIP, not a conflict; the run goes on and replaces the other period', async () => {
    const { dir, r } = setup(sameValues);
    const { code, out } = await upload(dir, r, true);
    expect(code).toBe(0);
    expect(out).toMatch(new RegExp(`${KEY}.*SKIP \\(CIV-4374: already read`));
    expect(out).toMatch(/conflict 0 /);
    expect(out).toContain('1 skipped as already read');
    expect(r.overwritten).toEqual([OTHER]);
    expect(r.store.get(KEY)).toBe(sameValues);
  });

  it('differs (the cta case: noTripPeriods missing from the published file): CONFLICT, the run stops, nothing written', async () => {
    const published = JSON.stringify(sidecar('20261231', { 1: { rep: { h: 10 } }, 2: { rep: { h: 8 } } }));
    for (const write of [false, true]) {
      const { dir, r } = setup(published);
      const { code, out } = await upload(dir, r, write);
      expect(code).toBe(1);
      expect(out).toContain(`CONFLICT (CIV-4374 refused: the published sidecar is already read under the main-stretch rule)`);
      expect(out).toContain('routes.1.noTripPeriods: (absent) -> ["late"]');
      expect(out).toMatch(/^CONFLICT: 1 key\(s\)/m);
      expect(r.overwritten).toEqual([]);
      expect(r.store.get(KEY)).toBe(published);
    }
  });

  it('the dry run fails on any CONFLICT left in the upload plan', () => {
    const wf = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    const gate = wf.slice(wf.indexOf('- name: Fail the dry run on any CONFLICT'));
    expect(gate).toMatch(/grep -l "\^CONFLICT: " "\$OUT"\/upload-plan\.txt "\$OUT"\/\*\/upload-plan\.txt/);
    expect(gate.slice(0, gate.indexOf('- name:', 10))).not.toContain('continue-on-error');
    expect(wf.indexOf('- name: Fail the dry run on any CONFLICT')).toBeGreaterThan(wf.indexOf('- name: Upload plan (dry run'));
  });
});
