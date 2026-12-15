import { describe, expect, it } from 'vitest';
import { onDemandEndsSentence } from '../noticeCopy';

describe('a zone’s last day is said with its date (CIV-5800)', () => {
  it('names the service and the date', () => {
    expect(onDemandEndsSentence('RTS On Demand', '2027-01-22')).toBe('RTS On Demand ends in this zone after January 22, 2027.');
  });
  it('says nothing without a date', () => {
    expect(onDemandEndsSentence('RTS On Demand', undefined)).toBeNull();
  });
});
