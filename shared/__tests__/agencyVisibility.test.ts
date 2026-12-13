import { describe, expect, it } from 'vitest';
import { isAgencyVisibleInBrowser } from '../agencyVisibility.js';

const production = { mode: 'public' as const };

describe('isAgencyVisibleInBrowser', () => {
  it('hides staged agencies in every environment', () => {
    expect(isAgencyVisibleInBrowser({ staged: true }, { mode: 'dev' })).toBe(false);
  });

  it('shows ordinary agencies in production', () => {
    expect(isAgencyVisibleInBrowser({}, production)).toBe(true);
  });

  it('shows hidden agencies only in dev or beta when marked beta-only', () => {
    expect(isAgencyVisibleInBrowser({ shows: 'mac' }, { mode: 'dev' })).toBe(true);
    expect(isAgencyVisibleInBrowser({ shows: 'preview' }, { mode: 'preview' })).toBe(true);
    expect(isAgencyVisibleInBrowser({ shows: 'preview' }, { mode: 'beta' })).toBe(true);
    expect(isAgencyVisibleInBrowser({ shows: 'preview' }, production)).toBe(false);
    expect(isAgencyVisibleInBrowser({ shows: 'mac' }, { mode: 'beta' })).toBe(false);
  });
});
