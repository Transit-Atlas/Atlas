// CIV-6628 (Ryan, 2026-12-21, picked 1): a part of the day that jumps between its neighbouring schedules is marked no claim;
// the figure stays. TTC 501's Oct 2017 Midday and Evening "every 24" between 2016's and 2018's 5–10 and 9 or 10.
import { describe, expect, it } from 'vitest';
import { historyJumps, HISTORY_JUMP_RATIO } from './historyJumps';
import { MCP_ANSWER_NOTES } from './answerNotes';

const TTC_501 = [
  { schedule: 'Oct 2016', 'AM peak': 'every 9 min', Midday: 'every 5–10 min', 'PM peak': 'every 5–10 min', Evening: 'every 9 min' },
  { schedule: 'Oct 2017', 'AM peak': 'every 15 min', Midday: 'every 24 min', 'PM peak': 'every 15 min', Evening: 'every 24 min', Late: 'every 39 min' },
  { schedule: 'Oct 2018', 'AM peak': 'every 10 min', Midday: 'every 9 min', 'PM peak': 'every 10 min', Evening: 'every 10 min' },
];

describe('route_history marks a jump between neighbouring schedules no claim (CIV-6628)', () => {
  it('marks TTC 501 Oct 2017 Midday and Evening, keeping the figure, and nothing else', () => {
    const got = historyJumps(TTC_501);
    expect(got.map(j => `${j.schedule} ${j.partOfDay} ${j.figure}`).sort()).toEqual(['Oct 2017 Evening every 24 min', 'Oct 2017 Midday every 24 min']);
    expect(got.find(j => j.partOfDay === 'Midday')).toMatchObject({ before: 'every 5–10 min (Oct 2016)', after: 'every 9 min (Oct 2018)' });
  });
  it('a schedule whose neighbour has no figure for that part of the day is not marked (Late, 2017)', () => {
    expect(historyJumps(TTC_501).some(j => j.partOfDay === 'Late')).toBe(false);
  });
  it('marks a dip as well as a spike, never the first, last or today\'s row', () => {
    const rows = [
      { schedule: 'Sep 2015', Midday: 'every 30 min' },
      { schedule: 'Sep 2016', Midday: 'every 10 min' },
      { schedule: 'Sep 2017', Midday: 'every 30 min' },
      { schedule: "Today's schedule on Atlas's map", Midday: 'every 30 min' },
    ];
    expect(historyJumps(rows).map(j => j.schedule)).toEqual(['Sep 2016']);
  });
  it('a clean doubling and back is an ordinary schedule change, not a jump (Kingston 12, Aug 2023)', () => {
    expect(historyJumps([{ schedule: 'Aug 2022', Midday: 'every 30 min' }, { schedule: 'Aug 2023', Midday: 'every 60 min' }, { schedule: 'Sep 2025', Midday: 'every 30 min' }])).toEqual([]);
  });
  it('the note reads the one ratio', () => {
    expect(MCP_ANSWER_NOTES.historyNoClaim(HISTORY_JUMP_RATIO)).toContain(`more than ${HISTORY_JUMP_RATIO} times`);
  });
});
