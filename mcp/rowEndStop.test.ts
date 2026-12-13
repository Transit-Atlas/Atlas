import { describe, expect, it } from 'vitest';

describe('a branch ends at its own last stop (#1719)', () => {
  it("reads the agency's checked end where stopOrder stops short of it (TTC 501 toward Long Branch ended at Humber)", async () => {
    const { rowEndStop } = await import('./atlasData');
    expect(rowEndStop({ stopOrder: ['6813', '6523'], endStopId: '5511' } as never)).toBe('5511');
    expect(rowEndStop({ stopOrder: ['6813', '6523'] } as never)).toBe('6523');
    expect(rowEndStop({ endStopId: '5511' } as never)).toBeNull();
  });
});
