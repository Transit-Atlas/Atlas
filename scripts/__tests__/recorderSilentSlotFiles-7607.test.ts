import type { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { RECORDER_SLUGS } from '../../shared/liveArchiveFeeds';
import { dayListJson, dayListKey, LIVE_SLOT_FILE_SPANS, type SeenSlot, slotFile, slotFileKey } from '../../shared/liveSlotFiles';
import { liveRecorderFeed } from '../../shared/liveRecorderFeeds';
import { silentRecorderFeeds } from '../ops/recorderSilentR2';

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
