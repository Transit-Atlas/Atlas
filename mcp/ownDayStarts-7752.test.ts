/** CIV-7752: the Overnight words and the trips each way are read from a day's own trips: not the night before's, and with this night's from the next day's file. */
import { describe, expect, it } from 'vitest';
import { ownDayStarts } from '../shared/nightStarts';

const evening = [600, 720, 840, 960, 1080, 1200, 1320, 1410];

describe("a day's own trips", () => {
  it("leaves out the night before's (NJ Transit 139 on Sunday: 2:07 AM, with the day's first at 3:39)", () => {
    expect(ownDayStarts([127, 219, 330, ...evening], [...evening, 1500], [300])).toEqual([219, 330, ...evening]);
  });
  it('has this night\'s, from the next day\'s file: by the clock after 2 AM (Metro-North Hudson on Sunday: 3:08 AM), past midnight before', () => {
    expect(ownDayStarts([276, ...evening], evening, [15, 110, 188, 330])).toEqual([188, 276, ...evening, 1455, 1550]);
  });
  it("swaps a weekday's own early trips for the same ones a night later (LIRR Far Rockaway: 12:36 AM is no first of the morning)", () => {
    expect(ownDayStarts([36, 143, 300, ...evening], [36, 143, 300, ...evening], [36, 143, 300, ...evening])).toEqual([143, 300, ...evening, 1476]);
  });
  it('goes by a quiet before the given first where the day before can\'t tell, and leaves a gap in the morning alone (NJ Transit 501 on Saturday: from 4:30, then none from 6:30 to 8:21)', () => {
    expect(ownDayStarts([20, 70, 330, 400, 460, ...evening], [100, 200], [], 330)).toEqual([330, 400, 460, ...evening]);
    expect(ownDayStarts([270, 390, 501, ...evening], [100, 200], [], 270)).toEqual([270, 390, 501, ...evening]);
    expect(ownDayStarts([20, 70, 330, ...evening], [100, 200], [])).toEqual([20, 70, 330, ...evening]);
  });
  it('never counts two nights where the day before can\'t tell (NJ Transit 139 on Saturday: 2:08 AM is Friday night\'s, and 2:07 this night\'s)', () => {
    // Saturday's own file: 2:08, 3:08, 4:00, 4:34, 5:18, 5:49, 6:10, with no long gap before the morning; Friday's last and its own are 12:43 AM.
    const saturday = [128, 188, 240, 274, 318, 349, 370, ...evening, 1483];
    expect(ownDayStarts(saturday, [...evening, 1483], [127, 219, 273], 240)).toEqual(saturday);
  });
});
