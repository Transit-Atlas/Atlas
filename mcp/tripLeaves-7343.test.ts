import { describe, expect, it } from 'vitest';
import { leavesOf } from './tripTools';

// CIV-7343 (Atlas-Internal#2312): GO, Union to Niagara Falls, weekday: one trip, at 4:57 PM.
describe('leavesOf', () => {
  it('gives the times where only a few trips run, in order and past midnight', () => {
    expect(leavesOf([{ start: 1017 }], false)).toEqual({ leaves: ['4:57 PM'] });
    expect(leavesOf([{ start: 1600 }, { start: 1545 }], true).leaves?.[0]).toMatch(/^1:45 AM/);
  });
  it('gives them for one bus an hour, where no hour has a figure', () => {
    expect(leavesOf([600, 660, 720, 780, 840].map(start => ({ start })), false).leaves).toEqual(['10 AM', '11 AM', '12 PM', '1 PM', '2 PM']);
  });
  it('gives none where the hours say it, or where nothing runs', () => {
    expect(leavesOf([600, 630, 660, 690].map(start => ({ start })), true)).toEqual({});
    expect(leavesOf([], false)).toEqual({});
  });
});
