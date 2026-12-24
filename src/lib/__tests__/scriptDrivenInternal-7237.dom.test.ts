// @vitest-environment-options {"url": "https://www.transitatlas.fyi/"}
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isInternalTestSession } from '../../../shared/internalTest';

const driven = (value: boolean) => Object.defineProperty(window.navigator, 'webdriver', { configurable: true, value });

describe('a script-driven browser is Atlas\'s own visit (CIV-7237)', () => {
  beforeEach(() => { window.localStorage.clear(); window.history.replaceState({}, '', '/'); });
  afterEach(() => { driven(false); });

  it('is internal on www, and nothing is saved for the next visit', () => {
    driven(true);
    expect(isInternalTestSession()).toBe(true);
    expect(window.localStorage.length).toBe(0);
    driven(false);
    expect(isInternalTestSession()).toBe(false);
  });

  it('a normal browser is still counted', () => {
    driven(false);
    expect(isInternalTestSession()).toBe(false);
  });

  it('?atlas_internal=1 still marks the browser', () => {
    window.history.replaceState({}, '', '/?atlas_internal=1');
    expect(isInternalTestSession()).toBe(true);
    window.history.replaceState({}, '', '/');
    expect(isInternalTestSession()).toBe(true);
  });
});
