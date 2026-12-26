import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isNewerBuild, reloadForMissingCode, RELOAD_GAP_MS, UPDATE_CHECK_COOLDOWN_MS } from '../appUpdate';

describe('isNewerBuild', () => {
  it('detects a different published build', () => {
    expect(isNewerBuild('old-sha', 'new-sha')).toBe(true);
  });

  it('does not report a match or an unavailable build as newer', () => {
    expect(isNewerBuild('same-sha', 'same-sha')).toBe(false);
    expect(isNewerBuild('local', null)).toBe(false);
    expect(isNewerBuild('', 'new-sha')).toBe(false);
  });
});

describe('update check cooldown (CIV-977)', () => {
  it('checks /api/version at most once every 6 hours per tab', () => {
    expect(UPDATE_CHECK_COOLDOWN_MS).toBe(6 * 60 * 60 * 1000);
  });
});

describe('a code file that is gone after a deploy (CIV-7179)', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  });
  const tried = async (latest: string | null, reload = vi.fn()) => { await reloadForMissingCode(reload, async () => latest); return reload; };

  it('loads the page again once when the build is the same, since the other host names its files differently (CIV-7306)', async () => {
    const reload = await tried('old-sha');
    await tried('old-sha', reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads the page again when a newer build is live, once, whichever build answers next', async () => {
    const reload = await tried('new-sha');
    await tried('new-sha', reload);
    await tried('newer-sha', reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can do so again for a later deploy', async () => {
    const reload = await tried('new-sha');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + RELOAD_GAP_MS);
    await tried('newer-sha', reload);
    vi.restoreAllMocks();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('leaves the page alone when the site does not answer (offline)', async () => {
    expect(await tried(null)).not.toHaveBeenCalled();
  });

  it('never loops where the browser keeps nothing for the tab', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => undefined });
    expect(await tried('new-sha')).not.toHaveBeenCalled();
  });
});
