import type { ReactNode } from 'react';
import { PILL_COUNT } from '../../styles';

/**
 * The light words after a chip's name: the top bar's "Live 11" count, and the view chip's shown view ("View Frequency",
 * CIV-5722, Ryan 2026-12-14: "in light text like beside live here"). One piece, so both always look alike.
 */
export default function PillCount({ children }: { children: ReactNode }) {
  return <span className={PILL_COUNT}>{children}</span>;
}
