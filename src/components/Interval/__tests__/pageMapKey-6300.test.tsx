// @vitest-environment jsdom
// CIV-6300: Studio's Live had no colour key, because the main map drew it and left it out on Studio's pages.
import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_NOW } from '../../../../shared/noticeCopy';
import { mapKeyFor, type LineColours } from '../mapKeyFor';

const page = { overlay: null as { lineColours: LineColours } | null };
vi.mock('../../../context/PageMapOverlay', () => ({ usePageMapOverlay: () => page }));
vi.mock('../../../context/ColorVisionContext', () => ({ useColorVision: () => ({ colorVisionFriendly: false, setColorVisionFriendly: () => {} }) }));

import { PageMapKey } from '../PageMapKey';

const key = (props: Partial<Parameters<typeof PageMapKey>[0]>) => render(<PageMapKey lightMode shown ownKey={false} live={false} pageView={false} contextMetric={null} {...props} />).container;
const heading = (c: HTMLElement) => [...c.querySelectorAll('[data-legend-bar] p .font-bold')].map(e => e.textContent).join(' ') || null;
beforeEach(() => { page.overlay = null; });

describe('the map has one key, by what its lines are coloured by', () => {
  it("Studio's Live draws the very key normal Live does", () => {
    page.overlay = { lineColours: 'frequencyNow' };
    const studio = key({ pageView: true });
    expect(heading(studio)).toBe(MAP_KEY_FREQUENCY_NOW);
    expect(studio.innerHTML).toBe(key({ live: true }).innerHTML);
  });
  it("a Studio page in the timetable's colours draws the main map's", () => {
    page.overlay = { lineColours: 'frequency' };
    expect(heading(key({ pageView: true }))).toBe(MAP_KEY_FREQUENCY);
    expect(heading(key({}))).toBe(MAP_KEY_FREQUENCY);
  });
  it('lines in other colours, a page still opening, Night and Frequent Service (which draw their own) and the setting off have none', () => {
    page.overlay = { lineColours: null };
    expect(heading(key({ pageView: true }))).toBeNull();
    page.overlay = null;
    expect(heading(key({ pageView: true }))).toBeNull();
    expect(mapKeyFor({ shown: true, ownKey: true, live: false, page: null })).toBeNull();
    expect(readFileSync('src/apps/Interval.tsx', 'utf8')).toContain('ownKey={!!nightServiceView || !!frequentServiceView}');
    expect(mapKeyFor({ shown: false, ownKey: false, live: true, page: { lineColours: 'frequencyNow' } })).toBeNull();
  });
});
