import { describe, expect, it } from 'vitest';
import {
  capitalizeFirst,
  delayAmount,
  headwayAbout,
  headwayAboutRange,
  headwayAmount,
  headwayBandLabel,
  headwayFilterCaption,
  headwayEvery,
  headwayFilterLabel,
  headwayOrBetter,
  headwayTierLabel,
  runTimeAmount,
} from '../headwayText';

describe('headwayText', () => {
  it('every: a stated spacing', () => {
    expect(headwayEvery(10)).toBe('every 10 min');
    expect(headwayEvery(60)).toBe('every 60 min');
  });

  it('or better: what a filter means', () => {
    expect(headwayOrBetter(10)).toBe('every 10 min or better');
    expect(headwayOrBetter(30)).toBe('every 30 min or better');
  });

  it('filter label: the pickers\' short wording, and no limit is All (#1011)', () => {
    expect(headwayFilterLabel(15)).toBe('≤15 min');
    expect(headwayFilterLabel(Infinity)).toBe('All');
  });

  it('filter caption: away from its picker, no limit is All frequencies (CIV-4611)', () => {
    expect(headwayFilterCaption(15)).toBe('≤15 min');
    expect(headwayFilterCaption(Infinity)).toBe('All frequencies');
  });

  it('about: a measured spacing', () => {
    expect(headwayAbout(16)).toBe('every 16 min');
    expect(headwayAbout(60)).toBe('every 60 min');
  });

  it('about range: both ends in minutes, collapsed when equal, split above 60', () => {
    expect(headwayAboutRange(6, 12)).toBe('every 6–12 min');
    expect(headwayAboutRange(10, 10)).toBe('every 10 min');
    expect(headwayAboutRange(30, 90)).toBe('every 30–90 min');
  });

  it('tier label and band label', () => {
    expect(headwayTierLabel(10)).toBe('≤10 min');
    expect(headwayTierLabel(60)).toBe('≤60 min');
    expect(headwayBandLabel(16, 30)).toBe('16–30 min');
  });

  it('amount: bare spacing, always minutes', () => {
    expect(headwayAmount(10)).toBe('10 min');
    expect(headwayAmount(60)).toBe('60 min');
    expect(headwayAmount(61)).toBe('61 min');
    expect(headwayAmount(120)).toBe('120 min');
  });

  it('delay amount is not a headway', () => {
    expect(delayAmount(3)).toBe('3 min');
    expect(delayAmount(2.5)).toBe('2.5 min');
  });

  it('run time: a trip\'s length, to the whole minute', () => {
    expect(runTimeAmount(42)).toBe('42 min');
    expect(runTimeAmount(125)).toBe('125 min');
    expect(runTimeAmount(41.6)).toBe('42 min');
    expect(runTimeAmount(41.4)).toBe('41 min');
  });

  describe('units above 60 minutes', () => {
    it('exact spacings stay in minutes, never hours', () => {
      expect(headwayEvery(90)).toBe('every 90 min');
      expect(headwayEvery(120)).toBe('every 120 min');
      expect(headwayEvery(75)).toBe('every 75 min');
      expect(headwayOrBetter(120)).toBe('every 120 min or better');
    });
    it('about prints the exact minutes, never rounded to the half hour (#1239)', () => {
      expect(headwayAbout(61)).toBe('every 61 min');
      expect(headwayAbout(63)).toBe('every 63 min');
      expect(headwayAbout(80)).toBe('every 80 min');
      expect(headwayAbout(87.6)).toBe('every 87.6 min');
      expect(headwayAbout(90)).toBe('every 90 min');
      expect(headwayAbout(120)).toBe('every 120 min');
    });
  });

  describe('non-integers', () => {
    it('prints one decimal and never float noise', () => {
      expect(headwayEvery(7.5)).toBe('every 7.5 min');
      expect(headwayAbout(0.1 + 0.2)).toBe('every 0.3 min');
      expect(headwayAbout(16.04)).toBe('every 16 min');
    });
  });

  describe('missing values', () => {
    it('print a dash, never "NaN" or "null"', () => {
      for (const bad of [null, undefined, NaN, Infinity]) {
        expect(headwayEvery(bad)).toBe('—');
        expect(headwayOrBetter(bad)).toBe('—');
        expect(headwayAbout(bad)).toBe('—');
        expect(headwayAmount(bad)).toBe('—');
        expect(delayAmount(bad)).toBe('—');
        expect(runTimeAmount(bad)).toBe('—');
      }
      expect(headwayTierLabel(Infinity)).toBe('—');
    });
  });

  it('capitalizeFirst', () => {
    expect(capitalizeFirst('every 10 min')).toBe('Every 10 min');
    expect(capitalizeFirst('')).toBe('');
  });
});

describe('headwayAboutRange: ends that print the same (CIV-1155)', () => {
  it('reads as one value, never "every 60–60 min"', () => {
    expect(headwayAboutRange(59.96, 60.04)).toBe('every 60 min');
    expect(headwayAboutRange(89.96, 90.04)).toBe('every 90 min');
    expect(headwayAboutRange(14.98, 15.02)).toBe('every 15 min');
  });
  it('keeps ranges whose ends differ', () => {
    expect(headwayAboutRange(6, 12)).toBe('every 6–12 min');
    expect(headwayAboutRange(50, 100)).toBe('every 50–100 min');
    // Above 60 each end prints its own minutes (#1239): TTC 403 midday read "every 90–120".
    expect(headwayAboutRange(75, 105)).toBe('every 75–105 min');
  });
});
