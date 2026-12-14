/** Whether the visitor asked for less motion (prefers-reduced-motion); false where there is no window (CIV-5632: one check, not three). */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
