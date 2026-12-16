/**
 * The address this document was loaded at (CIV-6157). Its HTML holds that page's data and no other page's, so a page reached by a
 * link inside Atlas has to read its own. main.tsx imports this first, so it is read before any link is followed.
 */
export const LOADED_PATH = typeof window === 'undefined' ? '' : window.location.pathname;

/** Opens the current address as a fresh document, so LOADED_PATH is this page's. */
export const loadInFull = () => window.location.reload();
