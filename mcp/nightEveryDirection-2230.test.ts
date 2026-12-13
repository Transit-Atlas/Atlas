/** CIV-4368 (#2230): night_service and "runs all night" grade a route only when every direction runs at night (CIV-1331). */
import { describe, expect, it } from 'vitest';
import { nightGradeOf } from './atlasData/night';

describe('nightGradeOf (#2230)', () => {
  it('gives no night grade when only one direction runs at night (SEPTA T5)', () => {
    expect(nightGradeOf([{ directionId: 0, nightService60: true }, { directionId: 1 }] as never)).toBeNull();
  });
  it('grades a route that runs at night both ways by its loosest direction', () => {
    expect(nightGradeOf([{ directionId: 0, nightService60: true }, { directionId: 1, nightService90: true }] as never)).toBe(90);
    expect(nightGradeOf([{ directionId: 0, nightService30: true }, { directionId: 1, nightService30: true }] as never)).toBe(30);
  });
});
