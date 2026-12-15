/**
 * #1703 / CIV-4146: the whole build, R2 and fs mocked, proves main() asks v1OverV2Refusal before any write.
 * A flag-off, non-dry-run build over a live v2 history-config.json prints the refusal, exits 1 and writes
 * nothing; the same live file with ATLAS_HISTORY_V2=1 is not refused. (v1OverV2Refusal itself is unit-tested
 * in historyV1OverV2Guard.test.ts.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capture, resetCapture } from './historyBuild/harness.js';
import { v1OverV2Refusal } from '../historyV2Flag.js';

/** A live history-config.json holding one History v2 snapshot. */
const LIVE_V2_CONFIG = JSON.stringify([
  { slug: 'alpha', routes: [{ routeShortName: '10', snapshots: [{ year: 2024, label: 'Jun 2024', weekdayHeadwayMin: 18, v2: true }] }] },
]);

vi.mock('dotenv', () => ({ config: () => ({}), default: { config: () => ({}) } }));
vi.mock('../r2.js', async () => {
  const { r2Mocks } = await import('./historyBuild/harness.js');
  const base = r2Mocks();
  return {
    ...base,
    r2Get: async (key: string) => (key === 'atlas/history-config.json' ? LIVE_V2_CONFIG : base.r2Get(key)),
  };
});
vi.mock('fs', async importOriginal => {
  const actual = await importOriginal<typeof import('fs')>();
  const { fakeRead, capture } = await import('./historyBuild/harness.js');
  const readFileSync = ((p: unknown, ...rest: unknown[]) => fakeRead(String(p)) ?? (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest)) as typeof actual.readFileSync;
  const writeFileSync = ((p: unknown, content: unknown) => { capture().files[String(p)] = String(content); }) as typeof actual.writeFileSync;
  const mkdirSync = (() => undefined) as unknown as typeof actual.mkdirSync;
  return { ...actual, readFileSync, writeFileSync, mkdirSync, default: { ...actual, readFileSync, writeFileSync, mkdirSync } };
});
vi.mock('../../scripts/build/build-history-agency-list.js', async () => {
  const { capture } = await import('./historyBuild/harness.js');
  return {
    writeHistoryAgencyList: (rows: unknown) => {
      const c = capture();
      c.agencyListRows = rows;
      c.resolveDone?.();
      return 0;
    },
  };
});

const ENV_KEYS = ['ATLAS_HISTORY_V2', 'R2_ACCESS_KEY_ID'] as const;
let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let savedArgv: string[] = [];

class ExitCalled extends Error {}

/** Runs the build; resolves at its first process.exit or once it has finished publishing, whichever comes first. */
async function runBuild(v2: boolean) {
  vi.resetModules();
  const cap = resetCapture();
  if (v2) process.env.ATLAS_HISTORY_V2 = '1';
  else delete process.env.ATLAS_HISTORY_V2;
  process.env.R2_ACCESS_KEY_ID = 'test';
  const exitCodes: Array<number | undefined> = [];
  let exited!: () => void;
  const exitedP = new Promise<void>(resolve => { exited = resolve; });
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCodes.push(code);
    exited();
    // Stop main() where it called exit, as the real exit would. Only the first call throws, so main()'s
    // own .catch (which calls exit(1) again) doesn't raise an unhandled rejection.
    if (exitCodes.length === 1) throw new ExitCalled(`process.exit(${code})`);
    return undefined as never;
  }) as typeof process.exit);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await import('../build-history.js');
  await Promise.race([cap.done, exitedP]);
  // Let any write already in flight land before asserting.
  await new Promise(resolve => setTimeout(resolve, 50));
  return { cap, exitCodes, errors: errors.mock.calls.map(c => String(c[0])) };
}

describe('build-history refuses a flag-off build over a live v2 config (#1703)', () => {
  beforeEach(() => {
    savedEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
    savedArgv = process.argv;
    // No --dry-run, no --verify-only: a real publishing build.
    process.argv = process.argv.slice(0, 2);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    process.argv = savedArgv;
    vi.restoreAllMocks();
  });

  it('flag off: prints the refusal, exits 1 and writes nothing to R2', async () => {
    const { cap, exitCodes, errors } = await runBuild(false);
    expect(exitCodes[0]).toBe(1);
    expect(errors[0]).toBe(v1OverV2Refusal(false, LIVE_V2_CONFIG));
    expect(errors[0]).toMatch(/Refusing to publish/);
    expect(cap.puts).toEqual({});
    expect(cap.historyConfig).toBeUndefined();
    expect(cap.agencyListRows).toBeUndefined();
    expect(cap.files).toEqual({});
    // Refused before any work: not even the archive was listed.
    expect(capture().listed).toEqual([]);
  }, 30_000);

  it('ATLAS_HISTORY_V2=1: the same live v2 config is not refused and the build publishes', async () => {
    const { cap, exitCodes, errors } = await runBuild(true);
    expect(exitCodes).toEqual([]);
    expect(errors.some(e => /Refusing to publish/.test(e))).toBe(false);
    expect(cap.historyConfig).toBeDefined();
    expect(Object.keys(cap.puts!)).toContain('atlas/history-config.json');
  }, 30_000);
});
