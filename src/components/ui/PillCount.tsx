import type { ReactNode } from 'react';
import { PILL_COUNT } from '../../styles';
import { PILL_VALUE_SEPARATOR } from '../../../shared/noticeCopy';

/**
 * The light words after a chip's name: the top bar's "Live 11" count, and the view chip's shown view ("View Frequency",
 * CIV-5722, Ryan 2026-12-14: "in light text like beside live here"). One piece, so both always look alike.
 */
/**
 * CIV-5798 (Ryan, 2026-12-14, picked 1: "Should this use this style for PM Peak or whatever word instead like non bolded"):
 * a pill that pairs a label with a value ("Now · PM peak"): the label keeps the pill's weight, the value is light.
 */
export function PillLabelValue({ label, value }: { label: ReactNode; value: ReactNode }) {
  // One span, so a flex chip keeps the space after the label.
  return <span>{label} <PillCount>{PILL_VALUE_SEPARATOR} {value}</PillCount></span>;
}

export default function PillCount({ children }: { children: ReactNode }) {
  return <span className={PILL_COUNT}>{children}</span>;
}
