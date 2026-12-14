/**
 * CIV-5603: the one JSON fetch with retries, shared by build-pmtiles and build-pmtiles-incremental (each had its own loop
 * that differed only in backoff and missingOk). A failed try logs the same warning or error line as before; after the
 * last try it returns null.
 */
export interface FetchJsonRetryOptions {
  retries: number;
  /** A 404 returns null at once, with no retries (an optional artifact that is not published yet, CIV-321). */
  missingOk?: boolean;
  /** The wait after a failed try, by zero-based attempt; `res` is the not-ok response, or undefined after a thrown error. */
  delayMs: (attempt: number, res?: Response) => number;
}

export async function fetchJsonWithRetry<T>(url: string, options: FetchJsonRetryOptions): Promise<T | null> {
  const { retries, missingOk = false, delayMs } = options;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (missingOk && res.status === 404) return null;
      if (!res.ok) {
        console.warn(`fetch ${url} not ok ${res.status}, retry ${i + 1}`);
        await new Promise(r => setTimeout(r, delayMs(i, res)));
        continue;
      }
      return await res.json() as T;
    } catch (e) {
      console.error(`Error fetching ${url} (try ${i + 1}):`, e);
      await new Promise(r => setTimeout(r, delayMs(i)));
    }
  }
  return null;
}
