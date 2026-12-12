import { useEffect } from 'react';
import Panel from './ui/Panel';
import PanelEmpty from './ui/PanelEmpty';
import { ModeFadeInOnMount } from './ModeTransition';
import { useSidebarFrame } from '../context/SidebarFrame';
import { loadingText } from '../../shared/noticeCopy';
import { FEATURES } from '../../shared/config';
import { usePageMapOverlay } from '../context/PageMapOverlay';

/**
 * The one loading panel a view shows where its sidebar card will open (CIV-1925 phase 4; History's since #1028 item 20):
 * the shared sidebar frame, the shared loading line, fading in from its first painted frame (CIV-1567). Every lazily
 * loaded view uses it as its fallback, and a view's own "still loading" state shows the same.
 */
export default function ViewLoadingPanel({ what }: { what: string }) {
  const { style } = useSidebarFrame();
  return (
    <ModeFadeInOnMount enabled={FEATURES.modeTransitions}>
      {fade => (
        <Panel sidebar style={style} className={fade || undefined}>
          <PanelEmpty kind="loading">{loadingText(what)}</PanelEmpty>
        </Panel>
      )}
    </ModeFadeInOnMount>
  );
}

/**
 * A map page's loading fallback (CIV-3216, Ryan: "we have the loading pill design from the main app don't we? So why
 * wouldn't we use that"): no card; the map shows the words in its own loading pill until the page arrives.
 */
export function ViewLoadingPill({ what }: { what: string }) {
  const { showPageLoading } = usePageMapOverlay();
  useEffect(() => showPageLoading(loadingText(what)), [what, showPageLoading]);
  return null;
}
