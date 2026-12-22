import { describe, expect, it } from 'vitest';
import { applyOverrides, keepOnLive, publishServiceStart } from '../releaseDiffOverrides';
import type { GateFlag } from '../releaseDiffRules';

// CIV-6671: on Dec 21 both refreshes died at publish because exo's new feed "does not start until 20270104" while its live
// timetable runs to 20270103. A red future-start now keeps that agency on its live files and the rest publish.
const red = (slug: string, flag: GateFlag['flag']): GateFlag => ({ slug, flag, level: 'red', message: '' } as GateFlag);
const none = { allow: [], allowDrop: false };

describe('a future-start agency stays on live and the release publishes (CIV-6671)', () => {
  it('exo, held only by future-start, is kept on live; nothing is blocked', () => {
    expect(keepOnLive(applyOverrides([red('exo', 'future-start')], none))).toEqual({ keep: ['exo'], blocked: [] });
  });
  it('an agency with any other red flag still blocks the release (Dec 21: lethbridge beside exo)', () => {
    const result = applyOverrides([red('exo', 'future-start'), red('lethbridge', 'drop')], none);
    expect(keepOnLive(result)).toEqual({ keep: ['exo'], blocked: ['lethbridge'] });
  });
  it('a future-start beside another unallowed red flag on the same agency blocks it', () => {
    expect(keepOnLive(applyOverrides([red('exo', 'future-start'), red('exo', 'drop')], none))).toEqual({ keep: [], blocked: ['exo'] });
  });
  it('an allowed red flag beside the future-start doesn\'t stop the keep', () => {
    const result = applyOverrides([red('exo', 'future-start'), red('exo', 'drop')], { allow: ['exo:drop'], allowDrop: false });
    expect(keepOnLive(result)).toEqual({ keep: ['exo'], blocked: [] });
  });
});

// CIV-6671: exo's trains zip carries today's autumn timetable (calendar from 20261207) and January's; only feed_info.txt says
// "feed_start_date 20270104". The refresh's hold reads the calendar start and didn't hold it; the publish gate read feed_info's
// and refused the release. Publish now reads the same calendar start.
describe('the publish gate reads the same start as the refresh hold (CIV-6671)', () => {
  it('exo: the calendar start wins over feed_info\'s', () => {
    expect(publishServiceStart('20261207', '20270104')).toBe('20261207');
  });
  it('a record with no calendar start keeps feed_info\'s, as before', () => {
    expect(publishServiceStart(null, '20270104')).toBe('20270104');
  });
});
