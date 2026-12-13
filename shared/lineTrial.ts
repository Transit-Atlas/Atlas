/**
 * CIV-4919: Ryan's three route-line options, shown on the real map because he asked to see them live ("i would need to see
 * this live i think"). Dev builds only: `?lineWidth=1` a little thicker lines, `2` a little thicker and full colour, `3`
 * same thickness, full colour only. Without the param, and in every public, preview and beta build, the lines are today's.
 * Read once when the page loads, so each option is its own URL.
 */
import { ATLAS_MODE, type AtlasMode } from './rules/flags';

export type LineTrial = 0 | 1 | 2 | 3;

/** The option a page's query string asks for; 0 (today's lines) unless this is a dev build. */
export function lineTrialFrom(search: string | undefined, mode: AtlasMode = ATLAS_MODE): LineTrial {
  if (mode !== 'dev' || !search) return 0;
  const value = new URLSearchParams(search).get('lineWidth');
  return value === '1' || value === '2' || value === '3' ? (Number(value) as LineTrial) : 0;
}

export const LINE_TRIAL: LineTrial = lineTrialFrom(typeof location === 'undefined' ? undefined : location.search);
/** Options 1 and 2: every base width stop this much thicker, px (the review page's options, CIV-4919). */
export const LINE_TRIAL_EXTRA_WIDTH_PX = 1;
/** Options 2 and 3: route lines at full colour at every zoom. */
export const LINE_TRIAL_FULL_COLOUR_OPACITY = 1;

export const lineTrialThicker = (trial: LineTrial = LINE_TRIAL): boolean => trial === 1 || trial === 2;
export const lineTrialFullColour = (trial: LineTrial = LINE_TRIAL): boolean => trial === 2 || trial === 3;
