import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import type { PMTiles } from 'pmtiles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getZxyWithRetry } from '../pmtilesRead';
import { fetchJsonWithRetry } from '../fetchJsonRetry';

// CIV-5337: old against new. The copies CIV-5602 and CIV-5603 replaced are held here verbatim (from 209bd48ed^ and
// df29332f5^); the new side is the shared helper with each call site's settings, read from that script's source (the
// scripts run on import, so their settings can't be imported). Every scripted failure must give the same result, tries,
// waits and log lines.

const pipelineSource = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf8');

/** One top-level declaration from a script's source, from its first line to the next line that is `}` or `};`. */
function declaration(source: string, start: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`not found: ${start}`);
  const end = /\n\};?\n/.exec(source.slice(from));
  if (!end) throw new Error(`no end for: ${start}`);
  return source.slice(from, from + end.index + end[0].length);
}

/** Evaluates TypeScript declarations with the given names in scope and returns the binding `name`. */
function evaluate<T>(code: string, name: string, scope: Record<string, unknown>): T {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(scope), `${js}\nreturn ${name};`)(...Object.values(scope)) as T;
}

/** Records every setTimeout wait while fake timers run. */
function recordWaits() {
  const waits: number[] = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => { waits.push(ms ?? 0); return real(fn, ms); }) as typeof setTimeout);
  return waits;
}

/** Settles a promise under fake timers, or reports it pending after `capMs` of fake time. */
async function drive<T>(run: () => Promise<T>, capMs = 600_000) {
  let outcome: { ok: unknown } | { error: string } | 'pending' = 'pending';
  const t0 = Date.now();
  const settled = run().then(v => { outcome = { ok: v }; }, e => { outcome = { error: e instanceof Error ? `${e.constructor.name}: ${e.message}` : `thrown ${String(e)}` }; });
  for (let step = 0; step < capMs / 1000 && outcome === 'pending'; step++) await vi.advanceTimersByTimeAsync(1000);
  if (outcome !== 'pending') await settled;
  return { outcome, elapsedMs: Date.now() - t0 };
}

describe('CIV-5602: the shared PMTiles tile read against the three old copies', () => {
  // --- Old copies, verbatim from 209bd48ed^ (function names suffixed; REQUEST_TIMEOUT_MS was 15_000 in both scripts).
  const REQUEST_TIMEOUT_MS = 15_000;

  async function oldIncremental(pmtiles: PMTiles, zoom: number, x: number, y: number, retries = 5) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await pmtiles.getZxy(zoom, x, y);
      } catch (e) {
        const isLast = attempt === retries;
        const message = (e as Error).message || '';
        const isTransient = /Bad response code: (429|5\d\d)/.test(message);
        if (isLast || !isTransient) throw e;
        const delayMs = 300 * 2 ** attempt + Math.random() * 200;
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
    throw new Error('getZxyWithRetry: exhausted retries without result');
  }

  async function oldCoverage(
    pmtiles: PMTiles,
    zoom: number,
    x: number,
    y: number,
    retries = 10,
  ): Promise<Awaited<ReturnType<PMTiles['getZxy']>>> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await Promise.race([
          pmtiles.getZxy(zoom, x, y),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`PMTiles request timeout after ${REQUEST_TIMEOUT_MS}ms`)), REQUEST_TIMEOUT_MS),
          ),
        ]);
      } catch (e) {
        const isLast = attempt === retries;
        const message = (e as Error).message || '';
        const isTransient = /Bad response code: (429|5\d\d)|PMTiles request timeout|fetch failed|EADDRNOTAVAIL|ECONNRESET|ETIMEDOUT|socket hang up/i.test(message);
        if (isLast || !isTransient) throw e;
        const delayMs = Math.min(15_000, 750 * 2 ** attempt) + Math.random() * 500;
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
    throw new Error('getZxyWithRetry: exhausted retries without result');
  }

  async function oldRemote(pmtiles: PMTiles, z: number, x: number, y: number, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await Promise.race([
          pmtiles.getZxy(z, x, y),
          new Promise<never>((_, reject) => setTimeout(
            () => reject(new Error(`PMTiles request timeout after ${REQUEST_TIMEOUT_MS}ms`)),
            REQUEST_TIMEOUT_MS,
          )),
        ]);
      } catch (error) {
        if (attempt === retries) throw error;
        await new Promise(resolve => setTimeout(resolve, 750 * 2 ** attempt));
      }
    }
    throw new Error('unreachable');
  }

  // --- New: each call site's options, read from its source.
  const incrementalOptions = evaluate<Parameters<typeof getZxyWithRetry>[4]>(
    declaration(pipelineSource('build-pmtiles-incremental.ts'), 'const INCREMENTAL_ZXY_RETRY'), 'INCREMENTAL_ZXY_RETRY', {});
  const coverageSource = pipelineSource('verify-pmtiles-coverage.ts');
  expect(coverageSource).toContain('const REQUEST_TIMEOUT_MS = 15_000;');
  const coverageOptions = evaluate<Parameters<typeof getZxyWithRetry>[4]>(
    declaration(coverageSource, 'const COVERAGE_ZXY_RETRY'), 'COVERAGE_ZXY_RETRY', { REQUEST_TIMEOUT_MS });
  const remoteSource = pipelineSource('verify-pmtiles-remote.ts');
  expect(remoteSource).toContain('const REQUEST_TIMEOUT_MS = 15_000;');
  const remoteLiteral = remoteSource.match(/getZxyWithRetry\(pmtiles, zoom, x, y, (\{.*\})\);/)?.[1];
  const remoteOptions = evaluate<Parameters<typeof getZxyWithRetry>[4]>(`const o = ${remoteLiteral};`, 'o', { REQUEST_TIMEOUT_MS });

  const sites = [
    { site: 'build-pmtiles-incremental', old: oldIncremental, options: incrementalOptions },
    { site: 'verify-pmtiles-coverage', old: oldCoverage, options: coverageOptions },
    { site: 'verify-pmtiles-remote', old: oldRemote, options: remoteOptions },
  ];

  // A script step: an error message to throw, 'hang' (never settles), 'string' (throws a non-Error), 'ok' (a tile), 'null' (no tile).
  const repeat = (step: string, n: number) => Array.from({ length: n }, () => step);
  const scripts: Record<string, string[]> = {
    'ok at once': ['ok'],
    'no tile': ['null'],
    '503 twice then ok': ['Bad response code: 503', 'Bad response code: 503', 'ok'],
    '429 every time': repeat('Bad response code: 429', 15),
    '404': ['Bad response code: 404'],
    '429 then 404': ['Bad response code: 429', 'Bad response code: 404'],
    'network errors then ok': ['fetch failed', 'ECONNRESET', 'socket hang up', 'ETIMEDOUT', 'EADDRNOTAVAIL', 'ok'],
    'hang then ok': ['hang', 'ok'],
    'hang every time': repeat('hang', 15),
    'other error': ['Something else broke'],
    'empty message then ok': ['', 'ok'],
    'non-Error throw then ok': ['string', 'ok'],
    'four 500s then ok': repeat('Bad response code: 500', 4).concat('ok'),
    'six 500s then ok': repeat('Bad response code: 500', 6).concat('ok'),
    'eleven 500s then ok': repeat('Bad response code: 500', 11).concat('ok'),
  };

  const scripted = (steps: string[]) => {
    let calls = 0;
    const pmtiles = {
      getZxy: (z: number, x: number, y: number) => {
        const step = steps[calls++] ?? 'ok';
        if (step === 'hang') return new Promise(() => {});
        if (step === 'ok') return Promise.resolve({ data: new Uint8Array([z, x, y]).buffer, etag: 'e' });
        if (step === 'null') return Promise.resolve(undefined);
        if (step === 'string') return Promise.reject('plain string');
        return Promise.reject(new Error(step));
      },
    } as unknown as PMTiles;
    return { pmtiles, calls: () => calls };
  };

  const runOne = async (fn: (pm: PMTiles) => Promise<unknown>, steps: string[]) => {
    const { pmtiles, calls } = scripted(steps);
    const waits = recordWaits();
    const result = await drive(() => fn(pmtiles));
    vi.restoreAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0.37);
    return { ...result, calls: calls(), waits };
  };

  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0.37); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  for (const { site, old, options } of sites) {
    for (const [name, steps] of Object.entries(scripts)) {
      it(`${site}: ${name}`, async () => {
        const before = await runOne(pm => old(pm, 7, 36, 46), steps);
        const after = await runOne(pm => getZxyWithRetry(pm, 7, 36, 46, options), steps);
        expect(after).toEqual(before);
      });
    }
  }

  it('the scripts exercise retries, filters and timeouts (a sanity check on the harness)', async () => {
    const r = await runOne(pm => oldCoverage(pm, 7, 36, 46), ['hang', 'Bad response code: 503', 'ok']);
    expect(r.calls).toBe(3);
    expect(r.outcome).toEqual({ ok: { data: new Uint8Array([7, 36, 46]).buffer, etag: 'e' } });
    expect(r.waits).toEqual([15_000, 750 + 0.37 * 500, 15_000, 1500 + 0.37 * 500, 15_000]);
    const remote = await runOne(pm => oldRemote(pm, 7, 36, 46), ['Bad response code: 404', 'ok']);
    expect(remote.calls).toBe(2);
    const incremental = await runOne(pm => oldIncremental(pm, 7, 36, 46), ['Bad response code: 404', 'ok']);
    expect(incremental).toMatchObject({ calls: 1, outcome: { error: 'Error: Bad response code: 404' } });
  });
});

describe('CIV-5603: the shared JSON fetch retry against the two old loops', () => {
  // --- Old loops, verbatim from df29332f5^ (function names suffixed; FeatureCollection typed as unknown here).
  type FeatureCollection = unknown;

  async function oldBuildPmtilesFetchJson(url: string, retries = 5, missingOk = false): Promise<FeatureCollection | null> {
    for (let i = 0; i < retries; i++) {
      try {
        const res = await fetch(url);
        // An optional artifact (CIV-321 sections) that is not published yet: no retries.
        if (missingOk && res.status === 404) return null;
        if (!res.ok) {
          console.warn(`fetch ${url} not ok ${res.status}, retry ${i+1}`);
          const retryAfter = Number(res.headers.get('retry-after'));
          const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : 1000 * 2 ** i;
          await new Promise(r => setTimeout(r, delayMs));
          continue;
        }
        return await res.json() as FeatureCollection;
      } catch (e) {
        console.error(`Error fetching ${url} (try ${i+1}):`, e);
        await new Promise(r => setTimeout(r, 1000 * 2 ** i));
      }
    }
    return null;
  }

  async function oldIncrementalFetchJson(url: string, retries = 5): Promise<FeatureCollection | null> {
    for (let i = 0; i < retries; i++) {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          console.warn(`fetch ${url} not ok ${res.status}, retry ${i + 1}`);
          await new Promise(r => setTimeout(r, 500 * (i + 1)));
          continue;
        }
        return await res.json() as FeatureCollection;
      } catch (e) {
        console.error(`Error fetching ${url} (try ${i + 1}):`, e);
        await new Promise(r => setTimeout(r, 500 * (i + 1)));
      }
    }
    return null;
  }

  // --- New: each script's fetchJson wrapper (and build-pmtiles' backoff), read from its source.
  const buildSource = pipelineSource('build-pmtiles.ts');
  const newBuildPmtilesFetchJson = evaluate<(url: string, retries?: number, missingOk?: boolean) => Promise<unknown>>(
    `${declaration(buildSource, 'const retryAfterOrDoubling')}\n${declaration(buildSource, 'function fetchJson(')}`,
    'fetchJson', { fetchJsonWithRetry });
  const newIncrementalFetchJson = evaluate<(url: string, retries?: number) => Promise<unknown>>(
    declaration(pipelineSource('build-pmtiles-incremental.ts'), 'function fetchJson('), 'fetchJson', { fetchJsonWithRetry });

  // A reply step: a status (with optional Retry-After), 'throw' (fetch rejects) or 'badjson' (200 with a body that isn't JSON).
  type Step = number | 'throw' | 'badjson' | { status: number; retryAfter: string };
  const reply = (step: Step): Promise<Response> => {
    if (step === 'throw') return Promise.reject(new TypeError('fetch failed'));
    if (step === 'badjson') return Promise.resolve(new Response('{not json', { status: 200 }));
    if (typeof step === 'object') return Promise.resolve(new Response('{}', { status: step.status, headers: { 'Retry-After': step.retryAfter } }));
    return Promise.resolve(new Response(JSON.stringify({ type: 'FeatureCollection', status: step }), { status: step }));
  };
  const scripts: Record<string, Step[]> = {
    '200': [200],
    '404': [404, 404, 404, 404, 404, 404],
    '404 then 200': [404, 200],
    '429 with Retry-After: 3 then 200': [{ status: 429, retryAfter: '3' }, 200],
    '429 with Retry-After: 0 then 200': [{ status: 429, retryAfter: '0' }, 200],
    '429 with a date Retry-After then 200': [{ status: 429, retryAfter: 'Wed, 21 Oct 2026 07:28:00 GMT' }, 200],
    '500 then 200': [500, 200],
    '500 every time': [500, 500, 500, 500, 500, 500],
    'thrown error then 200': ['throw', 200],
    'thrown every time': ['throw', 'throw', 'throw', 'throw', 'throw', 'throw'],
    'bad JSON then 200': ['badjson', 200],
    'bad JSON every time': ['badjson', 'badjson', 'badjson', 'badjson', 'badjson', 'badjson'],
    'mixed': [503, 'throw', { status: 429, retryAfter: '3' }, 'badjson', 200],
  };

  const runOne = async (fn: () => Promise<unknown>, steps: Step[]) => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(() => reply(steps[calls++] ?? 200)));
    const logs: Array<[string, ...string[]]> = [];
    const log = (level: string) => (...args: unknown[]) => { logs.push([level, ...args.map(a => (a instanceof Error ? `${a.constructor.name}: ${a.message}` : String(a)))]); };
    vi.spyOn(console, 'warn').mockImplementation(log('warn'));
    vi.spyOn(console, 'error').mockImplementation(log('error'));
    const waits = recordWaits();
    const result = await drive(fn);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    return { ...result, calls, waits, logs };
  };

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const url = 'https://example.test/atlas/ttc.json';
  for (const [name, steps] of Object.entries(scripts)) {
    for (const missingOk of [false, true]) {
      it(`build-pmtiles, missingOk ${missingOk}: ${name}`, async () => {
        const before = await runOne(() => oldBuildPmtilesFetchJson(url, 5, missingOk), steps);
        const after = await runOne(() => newBuildPmtilesFetchJson(url, 5, missingOk), steps);
        expect(after).toEqual(before);
      });
    }
    it(`build-pmtiles, default arguments: ${name}`, async () => {
      expect(await runOne(() => newBuildPmtilesFetchJson(url), steps)).toEqual(await runOne(() => oldBuildPmtilesFetchJson(url), steps));
    });
    it(`build-pmtiles-incremental: ${name}`, async () => {
      expect(await runOne(() => newIncrementalFetchJson(url), steps)).toEqual(await runOne(() => oldIncrementalFetchJson(url), steps));
      expect(await runOne(() => newIncrementalFetchJson(url, 2), steps)).toEqual(await runOne(() => oldIncrementalFetchJson(url, 2), steps));
    });
  }

  it('the scripts exercise waits, Retry-After and log lines (a sanity check on the harness)', async () => {
    const r = await runOne(() => oldBuildPmtilesFetchJson(url, 5, false), scripts['mixed']);
    expect(r.outcome).toEqual({ ok: { type: 'FeatureCollection', status: 200 } });
    expect(r.waits).toEqual([1000, 2000, 3000, 8000]);
    expect(r.logs.map(l => l[0])).toEqual(['warn', 'error', 'warn', 'error']);
    expect(r.logs[0]).toEqual(['warn', `fetch ${url} not ok 503, retry 1`]);
    expect(r.logs[3][2]).toMatch(/^SyntaxError: /);
  });
});
