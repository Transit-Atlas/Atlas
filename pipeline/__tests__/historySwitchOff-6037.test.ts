// CIV-6037: files read with the main-stretch switch off must not pass as read the current way.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSidecar } from '../historyV2.js';
import { sha256 } from '../historyPublishLib.js';
import { readByMainStretch, switchOffHashes } from '../historySwitchOff.js';

const body = (h: number, reading?: string) => JSON.stringify({ version: 2, slug: 'x', periodKey: 'p', refDate: '20240910', routes: { A: { rep: { h } } }, ...(reading ? { reading } : {}) });

describe('History marks a file as read by the main stretch only when it was (CIV-6037)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('a new file carries the mark only with the switch on', () => {
    vi.stubEnv('ATLAS_HEADLINE_FROM_TRUNK', '');
    expect(buildSidecar('x', 'p', '20240910', {})).not.toHaveProperty('reading');
    vi.stubEnv('ATLAS_HEADLINE_FROM_TRUNK', '1');
    expect(buildSidecar('x', 'p', '20240910', {}).reading).toBe('mainStretch');
  });

  it('a listed body is not trusted; the same file re-read since is', () => {
    const wrong = body(30, 'mainStretch');
    const hashes = new Set([sha256(wrong)]);
    expect(readByMainStretch(wrong, JSON.parse(wrong), hashes)).toBe(false);
    const right = body(15, 'mainStretch');
    expect(readByMainStretch(right, JSON.parse(right), hashes)).toBe(true);
    expect(readByMainStretch(body(15), JSON.parse(body(15)), hashes)).toBe(false);
  });

  it('lists the 287 files of the CIV-4374 writes and the 24 YRT and Spokane ones, each with a full hash', () => {
    const { saves } = JSON.parse(readFileSync('config/history-switch-off-saves.json', 'utf8')) as { saves: Record<string, string> };
    expect(Object.keys(saves)).toHaveLength(311);
    expect(Object.keys(saves).filter(k => /^history-v2\/(yrt|spokane)\//.test(k))).toHaveLength(24);
    expect([...switchOffHashes()].every(h => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(saves['history-v2/ttc/20251011.json']).toBeDefined();
  });
});
