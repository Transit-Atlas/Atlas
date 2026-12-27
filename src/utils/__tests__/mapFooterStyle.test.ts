import { describe, expect, it } from 'vitest';
import { MAP_FOOTER_HEIGHT_FALLBACK, MAP_NOTICE_SLOT, MAP_NOTICE_SLOT_RAISED, SIDEBAR_CARD_MAX_H, mapFooterStyle, sidebarCardFrame } from '../../styles';

// CIV-1057: the map notice pill sits above the bottom-left pills, never on their row.
describe('mapFooterStyle', () => {
  it('uses the measured footer row height', () => {
    expect(mapFooterStyle(72)).toEqual({ '--map-footer-h': '72px' });
  });

  it('falls back to one row of pills before it is measured', () => {
    expect(mapFooterStyle(undefined)).toEqual({ '--map-footer-h': MAP_FOOTER_HEIGHT_FALLBACK });
    expect(mapFooterStyle(null)).toEqual({ '--map-footer-h': MAP_FOOTER_HEIGHT_FALLBACK });
    expect(mapFooterStyle(0)).toEqual({ '--map-footer-h': MAP_FOOTER_HEIGHT_FALLBACK });
  });
});

describe('map notice slots', () => {
  it('sit above the measured footer row, and above the map key when it shows, on sm and up (CIV-1136)', () => {
    expect(MAP_NOTICE_SLOT).toContain('sm:bottom-[calc(2rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]');
    expect(MAP_NOTICE_SLOT_RAISED).toContain('sm:bottom-[calc(4.5rem+var(--map-footer-h,2rem)+var(--map-key-h,0px))]');
  });

  it('sit above the pills (bottom-6) and counts (bottom-16) rows on phones, and above the key', () => {
    expect(MAP_NOTICE_SLOT).toMatch(/(^| )bottom-\[calc\(6\.5rem\+var\(--map-credit-extra,0px\)\+var\(--map-key-h,0px\)\)\]/);
    expect(MAP_NOTICE_SLOT_RAISED).toMatch(/(^| )bottom-\[calc\(9rem\+var\(--map-credit-extra,0px\)\+var\(--map-key-h,0px\)\)\]/);
    expect(MAP_NOTICE_SLOT).not.toMatch(/(^| )bottom-6( |$)/);
  });
});

// CIV-6301: Live's route list ran down over the map key on a shorter window; only Studio's panels stopped above it.
describe('sidebar cards', () => {
  it("stop above the map key as well as the footer row, by the one height every left card takes", () => {
    const limit = 'max-h-[calc(100vh-80px-5*var(--text-grow,0px)-var(--map-footer-h,2rem)-var(--map-key-h,0px))]';
    expect(SIDEBAR_CARD_MAX_H.split(' ')).toContain(limit);
    expect(sidebarCardFrame(true).split(' ')).toContain(limit);
  });
});
