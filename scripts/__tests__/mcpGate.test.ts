/**
 * CIV-3199: the MCP answer gate's files stay what the gate promises. The snapshot holds only agencies the MCP may serve to
 * other tools (Atlas is a public repo) and stays under its cap; every call has exactly one pin; pins are written by the
 * gate, not by hand (each pin's text is a tool answer: JSON, or one of the tools' plain-text notes).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mayRedistribute } from '../../shared/rules/redistribution';
import { GATE_DATA_CAP_BYTES, PINS_DIR, formatPin, gateDiff, parsePin, readPins, type GateCall, type GatePin, type GateSnapshot } from '../../mcp/gate/gateFiles';

const GATE = resolve(import.meta.dirname, '../../mcp/gate');
const read = <T>(name: string): T => JSON.parse(readFileSync(join(GATE, name), 'utf8')) as T;
const snapshot = read<GateSnapshot>('snapshot.json');
const calls = read<GateCall[]>('calls.json');
const pinNames = readdirSync(join(GATE, PINS_DIR));
const pins = readPins();
const dataFiles = readdirSync(join(GATE, 'data'));

describe('MCP answer gate (CIV-3199)', () => {
  it('snapshots only agencies the MCP may serve to other tools', () => {
    expect(snapshot.agencies.filter(a => !mayRedistribute(a.slug, 'public')).map(a => a.slug)).toEqual([]);
  });

  it('keeps a closed agency only as a catalog row, so its refusal is pinned', () => {
    for (const slug of snapshot.catalogOnly ?? []) {
      expect(mayRedistribute(slug, 'public')).toBe(false);
      expect(dataFiles.filter(f => f.startsWith(`${slug}.`) || f.startsWith(`${slug}-`))).toEqual([]);
    }
  });

  it('holds no file for an agency outside the snapshot', () => {
    const allowed = new Set(['catalog-public.json.gz', 'history-config.json.gz', 'fetch.json.gz', 'atlas-coverage.json.gz',
      ...snapshot.agencies.flatMap(a => [`${a.slug}.json.gz`, ...(a.timetable ? [`${a.slug}-timetable.json.gz`] : [])])]);
    expect(dataFiles.filter(f => !allowed.has(f))).toEqual([]);
    expect(snapshot.agencies.filter(a => !dataFiles.includes(`${a.slug}.json.gz`)).map(a => a.slug)).toEqual([]);
  });

  it(`stays under ${GATE_DATA_CAP_BYTES / 1e6} MB`, () => {
    expect(dataFiles.reduce((n, f) => n + statSync(join(GATE, 'data', f)).size, 0)).toBeLessThanOrEqual(GATE_DATA_CAP_BYTES);
  });

  it('pins every call once, in the calls\' order, from a rolled release', () => {
    expect(snapshot.releaseId).toMatch(/^release-/);
    expect(new Set(calls.map(c => c.id)).size).toBe(calls.length);
    expect(pins.map(p => p.id).sort()).toEqual(calls.map(c => c.id).sort());
    expect(pinNames.filter(n => !n.endsWith('.txt'))).toEqual([]);
    expect(calls.length).toBeGreaterThanOrEqual(200);
  });

  it('covers every tool the server answers with, but request_more_use (hosted only)', async () => {
    const { SERVER_TOOLS } = await import('../../mcp/serverTools');
    const covered = new Set(calls.map(c => c.tool));
    expect(SERVER_TOOLS.map(t => t.name).filter(n => !covered.has(n))).toEqual([]);
  });

  it('keeps one plain file per pin, read back exactly as written (CIV-5200)', () => {
    for (const p of [{ id: 'a', ok: true, text: '{\n "x": 1\n}' }, { id: 'b', ok: false, text: '' }, { id: 'c', ok: true, text: 'two\n\nlines\n' }]) {
      expect(parsePin(p.id, formatPin(p))).toEqual(p);
    }
    expect(() => parsePin('x', '[1]\n')).toThrow(/format/);
    expect(existsSync(join(GATE, 'pins.json'))).toBe(false);
  });

  it('diffs a changed answer, a new call and a dropped one', () => {
    const before: GatePin[] = [{ id: 'a', ok: true, text: '{\n "x": 1\n}' }, { id: 'b', ok: true, text: 'same' }, { id: 'c', ok: true, text: 'gone' }];
    const after: GatePin[] = [{ id: 'a', ok: true, text: '{\n "x": 2\n}' }, { id: 'b', ok: true, text: 'same' }, { id: 'd', ok: false, text: 'new' }];
    const d = gateDiff(before, after, null);
    expect([d.changed.map(c => c.id), d.added.map(a => a.id), d.removed.map(r => r.id)]).toEqual([['a'], ['d'], ['c']]);
    expect(d.text()).toContain('line 2');
    expect(gateDiff(before, after.slice(0, 1), new Set(['a'])).removed).toEqual([]);
  });
});
