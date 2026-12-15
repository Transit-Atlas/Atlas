import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import WidePanel, { WidePanelHideProvider } from '../WidePanel';
import { PageMapOverlayProvider, usePageMapOverlay } from '../../../context/PageMapOverlay';
import { isInCardLayer } from '../../../utils/cardLayer';
import { showPanelLabel } from '../../../../shared/noticeCopy';

// CIV-5989 (Ryan: "If I click outside the agency panel here should i be able to hide it"): an empty-map click hides Studio's agency
// panel, and the pill in its place brings it back.
let dismiss = () => {};
function Page({ route }: { route: string | null }) {
  dismiss = usePageMapOverlay().onDismiss;
  return <WidePanelHideProvider canHide={!route}><WidePanel aria-label={route ?? 'Spokane Transit'}><p>figures</p></WidePanel></WidePanelHideProvider>;
}
const page = (route: string | null) => <PageMapOverlayProvider><Page route={route} /></PageMapOverlayProvider>;
const away = () => screen.getByText('figures').parentElement!.className.includes('!hidden');
const pill = () => screen.queryByRole('button', { name: showPanelLabel('Spokane Transit') });

describe('a click on the map hides the page panel (CIV-5989)', () => {
  it('hides, and the pill brings it back', () => {
    render(page(null));
    expect(away()).toBe(false);
    expect(pill()).toBeNull();
    act(() => dismiss());
    expect(away()).toBe(true);
    expect(isInCardLayer(pill())).toBe(true);
    fireEvent.click(pill()!);
    expect(away()).toBe(false);
    expect(pill()).toBeNull();
  });
  it('an open route is not hidden, and opening one shows the panel', () => {
    const { rerender } = render(page(null));
    act(() => dismiss());
    rerender(page('1 City Line'));
    expect(away()).toBe(false);
    act(() => dismiss());
    expect(away()).toBe(false);
    rerender(page(null));
    expect(away()).toBe(false);
  });
  it('the click that closes a route leaves the agency panel up', () => {
    const { rerender } = render(page('1 City Line'));
    act(() => { dismiss(); rerender(page(null)); });
    expect(away()).toBe(false);
  });
});
