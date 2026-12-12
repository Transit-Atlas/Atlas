import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { MAP_PAINTED_ATTR, PRERENDERED_HOME_HTML } from '../lib/prerenderedHome';
import { TRANSITION_BASE, Z_MODAL_TOP } from '../styles';

/** Longest the home text waits for the map: past this it steps aside anyway (no WebGL, a stalled style). */
const HOLD_MAX_MS = 15_000;

/**
 * CIV-4933: the home page's prerendered text stays on screen, in the same place, while the map mounts underneath and
 * until it paints its first frame, then fades out. The map is never delayed; this only covers the blank map. Only on
 * "/" opened directly (a deep link opens the map with no cover), and gone as soon as the address changes.
 */
export default function HomeHold() {
  const { pathname } = useLocation();
  const [held, setHeld] = useState(() => PRERENDERED_HOME_HTML !== '' && pathname === '/' && !document.documentElement.hasAttribute(MAP_PAINTED_ATTR));
  const [fading, setFading] = useState(false);
  useEffect(() => {
    if (!held) return;
    const root = document.documentElement;
    const release = () => setFading(true);
    if (root.hasAttribute(MAP_PAINTED_ATTR)) { release(); return; }
    const observer = new MutationObserver(() => { if (root.hasAttribute(MAP_PAINTED_ATTR)) release(); });
    observer.observe(root, { attributes: true, attributeFilter: [MAP_PAINTED_ATTR] });
    const timer = window.setTimeout(release, HOLD_MAX_MS);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [held]);
  useEffect(() => { if (held && pathname !== '/') setHeld(false); }, [held, pathname]);
  if (!held) return null;
  return (
    <div
      data-home-hold
      className={`fixed inset-0 overflow-auto bg-[var(--bg-app)] ${Z_MODAL_TOP} transition-opacity ${TRANSITION_BASE} ${fading ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      onTransitionEnd={() => { if (fading) setHeld(false); }}
      dangerouslySetInnerHTML={{ __html: PRERENDERED_HOME_HTML }}
    />
  );
}
