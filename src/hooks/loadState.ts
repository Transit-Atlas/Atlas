/**
 * The page-load words: still loading, could not load, or the figures.
 * `state` uses PageLoadState's words ('loading' | 'error' | 'ready'), so a page can hand
 * the status straight to that component. Other loaders (Live, on-demand loading) keep
 * their own shapes.
 */
export type LoadStatus = 'loading' | 'error' | 'ready';

export type LoadState<T> =
  | { state: 'loading'; data: null }
  | { state: 'error'; data: null }
  | { state: 'ready'; data: T };

/** CIV-6102: a load whose figures also say when they were read (ISO), for a page's "Updated …" line. */
export type ReadLoadState<T> = Exclude<LoadState<T>, { state: 'ready' }> | { state: 'ready'; data: T; readAt: string };
