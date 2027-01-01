import { useCallback, useEffect, useRef, useState } from 'react';
import { apiPath } from '../../shared/rules/paths';
import { keepMapLink } from './mapLinkAfterReload';

/** At most one /api/version check per tab every 6 hours (CIV-977); load, focus and a tab coming back still check once it has passed. */
export const UPDATE_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export function isNewerBuild(currentBuildId: string, latestBuildId: string | null): boolean {
  return Boolean(currentBuildId && latestBuildId && currentBuildId !== latestBuildId);
}

/** The build now live, or null when it can't be read. */
async function liveBuildId(): Promise<string | null> {
  try {
    const response = await fetch(`${apiPath('version')}?t=${Date.now()}`, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    return ((await response.json()) as { buildId?: string | null }).buildId ?? null;
  } catch {
    // Update checks are optional; a failed check should never affect the app itself.
    return null;
  }
}

const RELOADED_AT_KEY = 'atlas-reloaded-at';
/** The page never reloads by itself again within this long. */
export const RELOAD_GAP_MS = 60 * 60 * 1000;

/**
 * CIV-7179: a tab left open over a deploy asks for its own build's code files, which are gone, and Retry can't bring them back.
 * When a view's code file fails and the site answers, the page loads again, at the same address. The live build's ID doesn't
 * matter (CIV-7306): Vercel and Cloudflare name the same build's files differently, so a tab open while www moves between them
 * misses files under one ID. It does so once: if the file is missing after that too, or two builds answer in turn while a deploy
 * spreads, a second failure within RELOAD_GAP_MS is left alone. When the site doesn't answer (the visitor is offline, say)
 * nothing happens here and the view's own error text shows.
 */
export async function reloadForMissingCode(reload: () => void, latest: () => Promise<string | null> = liveBuildId): Promise<void> {
  if (await latest() === null) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT_KEY)) < RELOAD_GAP_MS) return;
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // Without storage a second failure couldn't be told from the first, so the page never reloads by itself.
    return;
  }
  keepMapLink();
  reload();
}

/** The errors of code files that didn't load, from Vite's own event, so a view that needed one can tell it from its own faults. */
const missingCode = new WeakSet<object>();

export function watchForMissingCode(): void {
  window.addEventListener('vite:preloadError', event => { missingCode.add((event as Event & { payload: Error }).payload); });
}

export const isCodeMissing = (error: unknown): boolean => typeof error === 'object' && error !== null && missingCode.has(error);

/**
 * The error boundaries call this with what they caught, so the page loads again only when a view on screen needed the missing
 * file. One fetched ahead of time (History's warm-up) or behind the scenes (analytics) never takes the page from the visitor.
 */
export function reloadIfCodeMissing(error: unknown, reload: () => void = () => window.location.reload(), latest?: () => Promise<string | null>): void {
  if (isCodeMissing(error)) void reloadForMissingCode(reload, latest);
}

export function useAppUpdate(enabled: boolean): boolean {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const lastCheckAt = useRef(0);

  const checkForUpdate = useCallback(async () => {
    // Vite's development server does not mount the Vercel version endpoint.
    // Avoid a noisy, expected 404 while working locally.
    if (import.meta.env.DEV) return;
    const now = Date.now();
    if (now - lastCheckAt.current < UPDATE_CHECK_COOLDOWN_MS) return;
    lastCheckAt.current = now;

    if (isNewerBuild(__ATLAS_BUILD_ID__, await liveBuildId())) setUpdateAvailable(true);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    const check = () => {
      if (!cancelled) void checkForUpdate();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkForUpdate, enabled]);

  return updateAvailable;
}
