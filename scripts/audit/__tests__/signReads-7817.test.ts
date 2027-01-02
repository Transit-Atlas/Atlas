import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { r2Get } from '../../../pipeline/r2';
import { readSaved } from '../check-sign-directions';

vi.mock('../../../pipeline/r2', () => ({ r2Get: vi.fn() }));

// CIV-7817: Cloudflare answers GitHub's machines 403 at the public address, so the daily check reads storage itself.
describe('where the sign check reads its timetables (CIV-7817)', () => {
  const publicRead = vi.fn();
  beforeEach(() => { vi.stubGlobal('fetch', publicRead); vi.mocked(r2Get).mockReset(); publicRead.mockReset(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('reads storage where the keys are set, and never the public address', async () => {
    vi.stubEnv('R2_ACCESS_KEY_ID', 'a-key');
    vi.mocked(r2Get).mockResolvedValue('{"routes":[]}');
    expect(await readSaved('miway-timetable.json')).toEqual({ routes: [] });
    expect(r2Get).toHaveBeenCalledWith('atlas/miway-timetable.json');
    expect(publicRead).not.toHaveBeenCalled();
  });

  it('reads the public address without them', async () => {
    vi.stubEnv('R2_ACCESS_KEY_ID', '');
    publicRead.mockResolvedValue(new Response('{"routes":[]}'));
    expect(await readSaved('miway-timetable.json')).toEqual({ routes: [] });
    expect(r2Get).not.toHaveBeenCalled();
  });

  it('fails, naming the file, when storage has none or the address refuses', async () => {
    vi.stubEnv('R2_ACCESS_KEY_ID', 'a-key');
    vi.mocked(r2Get).mockResolvedValue(null);
    await expect(readSaved('miway-timetable.json', 0)).rejects.toThrow("miway-timetable.json couldn't be read, so the signs weren't checked: it isn't in storage");
    expect(r2Get).toHaveBeenCalledTimes(1);
    vi.mocked(r2Get).mockRejectedValue(new Error('AccessDenied'));
    await expect(readSaved('miway-timetable.json', 0)).rejects.toThrow("miway-timetable.json couldn't be read, so the signs weren't checked: AccessDenied");
    vi.stubEnv('R2_ACCESS_KEY_ID', '');
    publicRead.mockResolvedValue(new Response('', { status: 403 }));
    await expect(readSaved('miway-timetable.json', 0)).rejects.toThrow('answered 403');
  });
});
