// CIV-5553 (Atlas-Internal#1723): Ryan closed the About panel and it reopened. The (i) button sits just above the panel's ×,
// outside the panel: a press there counted as a click outside and closed the panel, then the button's click toggled it open
// again. A press on the panel's own toggle is left to the button, so one click closes it and it stays closed.
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { useInfoPanel } from '../../appView/useInfoPanel';
import { useCloseOnOutsideClick } from '../useCloseOnOutsideClick';
import { ABOUT_PANEL_TOGGLE, PANEL_TOGGLE_ATTR } from '../../utils/cardLayer';

function AboutHarness() {
  const { infoOpen, toggleInfo, closeInfo } = useInfoPanel();
  const ref = useRef<HTMLDivElement>(null);
  useCloseOnOutsideClick(infoOpen, ref, closeInfo, ABOUT_PANEL_TOGGLE);
  return (
    <div>
      <button type="button" onClick={toggleInfo} {...{ [PANEL_TOGGLE_ATTR]: ABOUT_PANEL_TOGGLE }}>About</button>
      <button type="button">elsewhere</button>
      {infoOpen && <div ref={ref}>panel<button type="button" onClick={closeInfo}>close</button></div>}
    </div>
  );
}

const press = (el: HTMLElement) => { fireEvent.mouseDown(el); fireEvent.mouseUp(el); fireEvent.click(el); };

describe('the About panel stays closed when closed (CIV-5553)', () => {
  it('a press on the (i) while open closes it, and it stays closed', () => {
    render(<AboutHarness />);
    press(screen.getByText('About'));
    expect(screen.queryByText('panel')).not.toBeNull();
    press(screen.getByText('About'));
    expect(screen.queryByText('panel')).toBeNull();
  });

  it('the × and a press elsewhere still close it', () => {
    render(<AboutHarness />);
    press(screen.getByText('About'));
    press(screen.getByText('close'));
    expect(screen.queryByText('panel')).toBeNull();
    press(screen.getByText('About'));
    press(screen.getByText('elsewhere'));
    expect(screen.queryByText('panel')).toBeNull();
  });

  it('the header (i) and the About panel use this toggle', () => {
    const header = readFileSync('src/appView/AppHeaderBar.tsx', 'utf8');
    expect(header).toMatch(/onClick=\{toggleInfo\}\s*\{\.\.\.\{ \[PANEL_TOGGLE_ATTR\]: ABOUT_PANEL_TOGGLE \}\}/);
    expect(readFileSync('src/components/InfoPanel.tsx', 'utf8')).toContain('useCloseOnOutsideClick(open, panelRef, onClose, ABOUT_PANEL_TOGGLE)');
  });
});
