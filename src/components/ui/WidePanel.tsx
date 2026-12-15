import { createContext, forwardRef, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import Panel from './Panel';
import Pill from './Pill';
import { SIDEBAR_CARD_ABOVE_KEY } from '../../mapOverlayLayout';
import { SIDEBAR_CARD } from '../../styles';
import { useMapDismiss } from '../../hooks/useMapDismiss';
import { usePageMapOverlay } from '../../context/PageMapOverlay';
import { CARD_LAYER_ATTR } from '../../utils/cardLayer';
import { showPanelLabel } from '../../../shared/noticeCopy';

const WidePanelHidden = createContext<{ hidden: boolean; show: () => void }>({ hidden: false, show: () => {} });

/**
 * CIV-5989 (Ryan: "If I click outside the agency panel here should i be able to hide it"): a click on empty map hides the
 * page's panel, by the map's one dismiss rule (useMapDismiss). `canHide`: the page shows its agency panel, not an open route.
 */
export function WidePanelHideProvider({ canHide, children }: { canHide: boolean; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  const { dismissKey } = usePageMapOverlay();
  // As it was before this click: the click that closes a route brings the agency panel back, and never hides it too.
  const couldHide = useRef(canHide);
  useMapDismiss(dismissKey, couldHide.current, () => setHidden(true));
  useEffect(() => { couldHide.current = canHide; }, [canHide]);
  const value = useMemo(() => ({ hidden: hidden && canHide, show: () => setHidden(false) }), [hidden, canHide]);
  return <WidePanelHidden.Provider value={value}>{children}</WidePanelHidden.Provider>;
}

/**
 * The one wide sidebar panel frame for map pages, Studio's Live, Fleet and Schedules (CIV-1925, Ryan: "The panels in all 3 pages
 * have a slightly different base frame"; moved here with CIV-2003): the shared sidebar Panel above the map key, at the
 * frame's place and the search bar's width like every left card (#1917: it was 24.5rem, wider than the bar).
 * Hidden (CIV-5989), a pill with the panel's name stands in its place and brings it back; what it holds stays mounted, since
 * it also draws on the map. Anything new opening in the panel shows it.
 */
const WidePanel = forwardRef<HTMLDivElement, Omit<ComponentProps<typeof Panel>, 'sidebar' | 'enter' | 'className'>>(
  function WidePanel(props, ref) {
    const { hidden, show } = useContext(WidePanelHidden);
    const name = props['aria-label'];
    useEffect(() => { show(); }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
    const away = hidden && !!name;
    return (
      <>
        <Panel sidebar enter ref={ref} className={`${SIDEBAR_CARD_ABOVE_KEY}${away ? ' !hidden' : ''}`} {...props} />
        {away && (
          // Part of the card: a list open above it (Studio's feed status) stays open under a click here, so the pill never moves from under it.
          <div className={SIDEBAR_CARD} style={props.style} {...{ [CARD_LAYER_ATTR]: '' }}>
            <Pill tone="glass" size="segment" onClick={show} aria-label={showPanelLabel(name)} title={showPanelLabel(name)}>{name}</Pill>
          </div>
        )}
      </>
    );
  },
);
export default WidePanel;
