import { describe, expect, it, vi } from 'vitest';
import { askedAgain } from '../ops/askedAgain';

const file = (text: string) => ({ ContentLength: text.length, ETag: '"e"', text });
const whole = async (o: { text: string }) => Buffer.from(o.text);
const textOf = (got: object) => ('body' in got ? String(got.body) : null);

describe("a cloud job's small files asked for again (CIV-7913)", () => {
  it('are read from storage once in five minutes, then again', async () => {
    let now = 0;
    const again = askedAgain({ now: () => now }), read = vi.fn(async () => file(`at ${now}`));
    for (const [at, text] of [[0, 'at 0'], [299_999, 'at 0'], [300_000, 'at 300000']] as const) {
      now = at;
      expect(textOf(await again.file('a', read, whole))).toBe(text);
    }
    expect([read.mock.calls.length, again.answered()]).toEqual([2, 1]);
  });

  it('share one read when asked for together, each file its own', async () => {
    const again = askedAgain(), read = vi.fn(async () => file('x'));
    await Promise.all(['a', 'a', 'a', 'b'].map(key => again.file(key, read, whole)));
    expect([read.mock.calls.length, again.answered()]).toEqual([2, 2]);
  });

  it('are remembered as missing too, but a read that fails is tried again', async () => {
    const again = askedAgain(), missing = vi.fn(async () => { throw Object.assign(new Error('no'), { $metadata: { httpStatusCode: 404 } }); });
    for (let i = 0; i < 2; i++) await expect(again.file('gone', missing, whole)).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
    expect(missing).toHaveBeenCalledTimes(1);
    const broken = vi.fn(async () => { throw new Error('ECONNRESET'); }), short = vi.fn(async () => ({ ...file('whole'), text: 'who' }));
    for (let i = 0; i < 2; i++) {
      await expect(again.file('broken', broken, whole)).rejects.toThrow('ECONNRESET');
      await expect(again.file('short', short, whole)).rejects.toThrow('broke off');
    }
    expect([broken.mock.calls.length, short.mock.calls.length]).toEqual([2, 2]);
  });

  it('leave a big one, one of unknown size, and any past the most in all to storage', async () => {
    const again = askedAgain({ mostEach: 5, mostInAll: 8 }), big = file('123456'), unsized = { text: 'x' } as ReturnType<typeof file>;
    for (const object of [big, unsized]) for (let i = 0; i < 2; i++) expect(await again.file('odd', async () => object, whole)).toBe(object);
    const read = vi.fn(async () => file('12345'));
    for (const key of ['a', 'b', 'a', 'b']) expect(textOf(await again.file(key, read, whole))).toBe('12345');
    expect([read.mock.calls.length, again.answered()]).toEqual([3, 1]);
  });
});
