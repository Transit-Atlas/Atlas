import { useEffect, useState } from 'react';

/** Whether a CSS media query currently matches; updates when the window changes. */
export function useMediaQuery(query: string): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia(query);
    const onChange = () => setMatches(mediaQuery.matches);
    onChange();
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Phone-width screens (below Tailwind's sm breakpoint). */
export const PHONE_MEDIA_QUERY = '(max-width: 639px)';
/** A tablet or small window at very large browser text, as `narrow-large-text` in index.css (768px at 32px). */
export const LARGE_TEXT_TABLET_QUERY = '(min-width: 640px) and (width < 30rem)';
/** CIV-5586: a narrow phone, where Live's strips and dashboard tighten (was typed in three Live components). */
export const NARROW_PHONE_MEDIA_QUERY = '(max-width: 479px)';
/** Tailwind's md and up: wide enough for the on-demand failed notice in the map's footer row (CIV-1057). */
export const FOOTER_NOTICE_MEDIA_QUERY = '(min-width: 768px)';

/**
 * History, Compare and the map-and-sidebar pages (Live's tool page, Studio; CIV-1732) are desktop/tablet only: below sm
 * they are switched off everywhere and their addresses fall back to the map.
 */
export function phoneModeFlags(isPhone: boolean): { history: boolean; compareMode: boolean; mapApps: boolean } {
  return { history: !isPhone, compareMode: !isPhone, mapApps: !isPhone };
}
