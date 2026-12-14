/**
 * CIV-5602: the one PMTiles tile read with retries, shared by build-pmtiles-incremental, verify-pmtiles-remote and
 * verify-pmtiles-coverage (each had its own copy). Each caller keeps its own retry count, timeout, which errors are
 * worth a retry and backoff, passed as options.
 */
import type { PMTiles } from 'pmtiles';

export interface ZxyRetryOptions {
  /** Retries after the first try (attempts = retries + 1). */
  retries: number;
  /** Each try fails after this many ms when set (the timer is not cleared, as before). */
  timeoutMs?: number;
  /** Whether an error message is worth a retry; every error is when unset. */
  isTransient?: (message: string) => boolean;
  /** The wait before the next try, by zero-based attempt. */
  delayMs: (attempt: number) => number;
}

export async function getZxyWithRetry(
  pmtiles: PMTiles,
  zoom: number,
  x: number,
  y: number,
  options: ZxyRetryOptions,
): Promise<Awaited<ReturnType<PMTiles['getZxy']>>> {
  const { retries, timeoutMs, isTransient, delayMs } = options;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (timeoutMs === undefined) return await pmtiles.getZxy(zoom, x, y);
      return await Promise.race([
        pmtiles.getZxy(zoom, x, y),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`PMTiles request timeout after ${timeoutMs}ms`)), timeoutMs),
        ),
      ]);
    } catch (e) {
      const isLast = attempt === retries;
      if (isLast || (isTransient && !isTransient((e as Error).message || ''))) throw e;
      await new Promise(r => setTimeout(r, delayMs(attempt)));
    }
  }
  // Unreachable: the loop always returns or throws.
  throw new Error('getZxyWithRetry: exhausted retries without result');
}
