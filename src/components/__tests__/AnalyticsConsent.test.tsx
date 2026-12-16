import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRIVACY_SETTINGS_TITLE } from '../../../shared/noticeCopy';

const privacyRegionCountry = vi.fn(() => Promise.resolve('DE'));
vi.mock('../../lib/privacyRegion', () => ({ privacyRegionCountry: () => privacyRegionCountry() }));

describe('AnalyticsConsent on localhost (CIV-1335)', () => {
  afterEach(() => { privacyRegionCountry.mockClear(); });

  it('never shows the permission prompt or looks up the region', async () => {
    // jsdom serves tests from localhost by default.
    expect(window.location.hostname).toBe('localhost');
    const { default: AnalyticsConsent } = await import('../AnalyticsConsent');
    render(<AnalyticsConsent />);
    await Promise.resolve();
    expect(screen.queryByRole('dialog', { name: 'Analytics consent' })).toBeNull();
    expect(privacyRegionCountry).not.toHaveBeenCalled();
    expect(document.head.querySelector('script[src*="googletagmanager"]')).toBeNull();
  });

  it('moves focus into the Privacy settings dialog on open and closes it on Escape (CIV-6113)', async () => {
    const { default: AnalyticsConsent } = await import('../AnalyticsConsent');
    render(<AnalyticsConsent />);
    fireEvent(window, new Event('atlas:privacy-settings'));
    const dialog = await screen.findByRole('dialog', { name: PRIVACY_SETTINGS_TITLE });
    expect(dialog).toHaveAttribute('tabindex', '-1');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: PRIVACY_SETTINGS_TITLE })).toBeNull();
  });
});
