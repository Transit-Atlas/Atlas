import { fireEvent, render, screen } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SlowConnectionPanel, { readSlowPromptAnswered, rememberSlowPromptAnswered } from '../SlowConnectionPrompt';
import { isSlowConnection, useSlowConnection } from '../../utils/slowConnection';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_PROMPT_SLOT } from '../../styles';
import { SLOW_CONNECTION_ACCEPT, SLOW_CONNECTION_DECLINE, SLOW_CONNECTION_PROMPT } from '../../../shared/noticeCopy';

describe('isSlowConnection', () => {
  it('is slow for save-data and for 2G or 3G links only', () => {
    expect(isSlowConnection({ saveData: true, effectiveType: '4g' })).toBe(true);
    for (const t of ['slow-2g', '2g', '3g']) expect(isSlowConnection({ effectiveType: t })).toBe(true);
    expect(isSlowConnection({ effectiveType: '4g' })).toBe(false);
    expect(isSlowConnection({})).toBe(false);
    expect(isSlowConnection(null)).toBe(false);
  });
});

describe('useSlowConnection', () => {
  afterEach(() => { window.history.replaceState({}, '', '/'); });

  it('stays off with nothing reported, and when the feature is off', () => {
    expect(renderHook(() => useSlowConnection(true)).result.current).toBe(false);
    window.history.replaceState({}, '', '/?slowconnection=1');
    expect(renderHook(() => useSlowConnection(false)).result.current).toBe(false);
  });

  it('?slowconnection=1 makes it slow when the feature is on', () => {
    window.history.replaceState({}, '', '/?slowconnection=1');
    expect(renderHook(() => useSlowConnection(true)).result.current).toBe(true);
  });

  it('reads the browser\'s connection hints', () => {
    vi.stubGlobal('navigator', { ...navigator, connection: { effectiveType: '2g' } });
    expect(renderHook(() => useSlowConnection(true)).result.current).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('SlowConnectionPanel', () => {
  it('offers the choice with the agreed words and answers each way', () => {
    const accept = vi.fn(); const decline = vi.fn();
    render(<SlowConnectionPanel onAccept={accept} onDecline={decline} />);
    // CIV-4467: a card in the panel under the search bar, never a floating pill in the prompts' centred slot.
    const card = screen.getByRole('status');
    expect(card).toHaveTextContent(SLOW_CONNECTION_PROMPT);
    expect(card.className).not.toContain(MAP_PROMPT_SLOT);
    expect(document.documentElement.dataset.consentPrompt).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: SLOW_CONNECTION_ACCEPT }));
    fireEvent.click(screen.getByRole('button', { name: SLOW_CONNECTION_DECLINE }));
    expect(accept).toHaveBeenCalledTimes(1);
    expect(decline).toHaveBeenCalledTimes(1);
  });

  it('remembers the answer for the session', () => {
    sessionStorage.clear();
    expect(readSlowPromptAnswered()).toBe(false);
    rememberSlowPromptAnswered();
    expect(readSlowPromptAnswered()).toBe(true);
  });
});

/**
 * CIV-4467 guard (Ryan raised where this prompt sits three times: CIV-2004, CIV-3071, CIV-4467): the Data saver prompt
 * lives only in the panel under the search bar. It can't come back as a floating notice: its file uses the shared Panel
 * and none of the floating prompt pieces, and only SidebarControls renders it.
 */
describe('Data saver prompt placement guard', () => {
  const src = (rel: string) => readFileSync(join(__dirname, '..', '..', rel), 'utf8');
  it('is built on the shared Panel, with no floating prompt slot, pill or prompt flag', () => {
    const file = src('components/SlowConnectionPrompt.tsx');
    expect(file).toMatch(/from '\.\/ui\/Panel'/);
    for (const floating of ['MAP_PROMPT_SLOT', 'MapPromptPill', 'usePromptFlag', 'fixed ']) expect(file).not.toContain(floating);
  });
  it('is rendered only inside the search-bar panel, never by the app shell', () => {
    expect(src('components/Interval/SidebarControls.tsx')).toContain('<SlowConnectionPanel');
    // Phones: the same words in the phone's bottom sheet, where route and stop cards open (CIV-4467, the sheet Ryan
    // picked), under the sheet's own grip bar: the body is the sheet's first content, nothing else between.
    expect(src('components/Interval/SidebarControls.tsx')).toMatch(/bottomSheetBodyClass\(false, BOTTOM_SHEET_FIT_CONTENT\)\}>\s*(\{\/\*[^*]*\*\/\}\s*)?(<div className="[^"]*"><BottomSheetGrip \/><\/div>\s*)?<SlowConnectionBody/);
    expect(src('App.tsx')).not.toMatch(/<SlowConnection/);
    expect(src('components/AnalyticsConsent.tsx')).not.toContain('SLOW_CONNECTION_PROMPT');
  });
});
