import type { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { RECORDER_SLUGS } from '../../shared/liveArchiveFeeds';
import { dayListJson, dayListKey, LIVE_SLOT_FILE_SPANS, type SeenSlot, slotFile, slotFileKey } from '../../shared/liveSlotFiles';
import { liveRecorderFeed } from '../../shared/liveRecorderFeeds';
import { localHour } from '../../shared/liveAgencyConfig';
import { hourTripsKey } from '../../shared/liveTripsKeys';
import { loadLiveAgencyConfig } from '../live/live-agency-config';
import { SERVICE_HOURS_DAYS } from '../ops/recorderSilent';
import { silentRecorderFeeds } from '../ops/recorderSilentR2';

// A quiet feed's timetable is looked up in the archive before it is named: none is saved here (CIV-7888).
vi.mock('../../pipeline/r2', async original => ({ ...(await original<object>()), r2ListArchiveObjects: async () => [], r2GetArchiveBuffer: async () => null }));

// CIV-7607: once recordings are in slot files, the uptime check finds one silent agency among working ones, without a listing.
const DAY = 86_400, START = LIVE_SLOT_FILE_SPANS[0].from, NOW = START + 20 * DAY + 18 * 3600; // about midday in Toronto
const slugs = RECORDER_SLUGS.filter(s => liveRecorderFeed(s));
const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const vehicles = new Uint8Array(2_000), empty = new Uint8Array(200);

/** Every slot file of the last 2 hours, and each day's list of a feed recorded all day; `now` says what an agency has in a slot. */
function client(now: (slug: string) => Uint8Array | 'failed') {
  const asked: string[] = [];
  const slots = Array.from({ length: 48 }, (_, i) => i * 1800);
  const list = (start: number) => dayListJson(new Map(slugs.map(s => [s, slots.map((x): SeenSlot => [start + x, 2_000])])));
  const get = (key: string): Uint8Array | null => {
    const slot = Number(/\/(\d+)\.bin$/.exec(key)?.[1]);
    if (slot && key === slotFileKey(slot) && slot <= NOW) {
      const got = slugs.map(s => [s, now(s)] as const);
      return slotFile(slot, new Map(got.filter((g): g is readonly [string, Uint8Array] => g[1] !== 'failed')), [], got.filter(g => g[1] === 'failed').map(g => g[0]));
    }
    for (let d = 1; d < 20; d++) { const at = NOW - NOW % DAY - d * DAY; if (key === dayListKey(day(at))) return new TextEncoder().encode(list(at)); }
    return null;
  };
  const send = async (command: { constructor: { name: string }; input: { Key?: string } }) => {
    asked.push(command.constructor.name);
    const body = command.input.Key ? get(command.input.Key) : null;
    if (!body) throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
    return { Body: { transformToByteArray: async () => body } };
  };
  return { asked, s3: { send } as unknown as S3Client };
}

describe('silent recorder feeds from slot files (CIV-7607)', () => {
  it('names nobody while every agency has vehicles', async () => {
    const c = client(() => vehicles);
    expect(await silentRecorderFeeds(NOW, c.s3)).toEqual([]);
    expect(c.asked).not.toContain('ListObjectsV2Command');
    expect(c.asked.length).toBeLessThan(20);
  });
  it.each([['gives nothing', 'failed' as const], ['answers with no vehicles', empty]])('names the one agency whose feed %s, and no other', async (_, body) => {
    const c = client(slug => (slug === 'ttc' ? body : vehicles));
    expect((await silentRecorderFeeds(NOW, c.s3)).map(f => f.slug)).toEqual(['ttc']);
    expect(c.asked).not.toContain('ListObjectsV2Command');
  });
});

/** Everything the recorder saves (slot files, each saved hour, each day's list) of feeds with a vehicle whenever `runs` says so. */
function recorded(runs: (slug: string, sec: number) => boolean, nowSec: number) {
  const asked: string[] = [], keys: string[] = [], body = (slug: string, sec: number) => (runs(slug, sec) ? vehicles : empty);
  const json = (x: unknown) => new TextEncoder().encode(JSON.stringify(x));
  const seen = (slug: string, from: number, sec: number): SeenSlot[] => Array.from({ length: sec / 120 }, (_, i) => [from + i * 120, body(slug, from + i * 120).length]);
  const get = (key: string): Uint8Array | null => {
    const at = Number(/\/(\d+)\.\w+$/.exec(key)?.[1]);
    if (key.endsWith('.bin')) return key === slotFileKey(at) && at <= nowSec ? slotFile(at, new Map(slugs.map(s => [s, body(s, at)])), []) : null;
    const slug = Number.isFinite(at) ? slugs.find(s => key === hourTripsKey(s, at)) : undefined;
    if (slug) return at + 3600 + 1200 <= nowSec ? json({ seen: seen(slug, at, 3600) }) : null;
    const d = /(\d{4}-\d{2}-\d{2})\.json$/.exec(key)?.[1], start = d ? Date.parse(`${d}T00:00:00Z`) / 1000 : NaN;
    return d && key === dayListKey(d) && start + DAY + 1200 <= nowSec ? json(Object.fromEntries(slugs.map(s => [s, seen(s, start, DAY)]))) : null;
  };
  const send = async (command: { constructor: { name: string }; input: { Key?: string; Prefix?: string } }) => {
    asked.push(command.constructor.name);
    keys.push(command.input.Key ?? command.input.Prefix ?? '');
    if (command.input.Prefix) return { Contents: [] };
    const found = command.input.Key ? get(command.input.Key) : null;
    if (!found) throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
    return { Body: { transformToByteArray: async () => found } };
  };
  return { asked, keys, s3: { send } as unknown as S3Client };
}

describe('the check at night, when every feed is quiet (CIV-6370)', () => {
  const zone = (slug: string) => loadLiveAgencyConfig(slug).timeZone;
  const daytime = (slug: string, sec: number) => { const h = localHour(sec * 1000, zone(slug)); return h >= 6 && h < 23; };
  const night = NOW - 18 * 3600 + 8 * 3600; // 3 AM in Toronto, midnight on the Pacific coast
  it('names nobody, and reads the saved hours instead of every slot file', async () => {
    const c = recorded(daytime, night);
    expect(await silentRecorderFeeds(night, c.s3)).toEqual([]);
    expect(c.asked).not.toContain('ListObjectsV2Command');
    expect(c.asked.length).toBeLessThan(120);
  }, 30_000);
  it('still names a feed that stopped in the evening', async () => {
    const c = recorded((slug, sec) => daytime(slug, sec) && !(slug === 'ttc' && sec > night - 7 * 3600), night);
    expect((await silentRecorderFeeds(night, c.s3)).map(f => f.slug)).toEqual(['ttc']);
  }, 30_000);
  it('reads the saved hours first only once every day it reads is in slot files, so it never lists an older day twice', async () => {
    const slotFiles = (keys: string[]) => keys.filter(k => k.endsWith('.bin')).length, lists = (keys: string[]) => keys.filter(k => k.endsWith('/'));
    const eight = 8 * 3600, days = SERVICE_HOURS_DAYS + 2;
    const before = recorded(daytime, START + (days - 1) * DAY + eight), after = recorded(daytime, START + days * DAY + eight);
    expect(await silentRecorderFeeds(START + (days - 1) * DAY + eight, before.s3)).toEqual([]);
    expect(await silentRecorderFeeds(START + days * DAY + eight, after.s3)).toEqual([]);
    expect(slotFiles(before.keys)).toBeGreaterThan(200);
    expect(lists(before.keys)).toHaveLength(new Set(lists(before.keys)).size);
    expect(slotFiles(after.keys)).toBeLessThan(20);
    expect(lists(after.keys)).toEqual([]);
  }, 30_000);
});
