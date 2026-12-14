import { delayAmount } from './headwayText.js';

/** Round to a tenth (CIV-4826): the one tenth rounding Live figures use. */
export const roundTenth = (x: number): number => Math.round(x * 10) / 10;

/** CIV-5621: a count of seconds as minutes (or minutes as hours), to a tenth. Divides by 6 then 10, so it rounds exactly as the MCP always has. */
export const sixtiethsToTenth = (x: number): number => Math.round(x / 6) / 10;

/** Round to three decimals (CIV-5341): the one rounding Live shares and cut-off figures use. */
export const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** One rounding for minute figures on every Live surface: to a tenth of a minute, whole numbers without ".0", a real minus sign. */
export const tenth = (x: number): string => roundTenth(x).toString().replace('-', '−');

/**
 * "0.9 min", "1 min", "7.5 min", "−1.2 min": the map's shared minutes format (headwayText delayAmount: whole numbers as
 * they are, others to a tenth) with a real minus sign. The one writer of a minutes figure on Live: no "+", no "½", no
 * forced ".0" (Ryan, CIV-1160 question 5, 2026-11-13).
 */
export const minutesText = (x: number): string => delayAmount(roundTenth(x) || 0).replace('-', '−');

/** A gap between two vehicles: under a minute in whole seconds ("12 sec"), else minutesText (CIV-2021: "0.2 min apart" read as a glitch). */
export const gapText = (min: number): string => (min < 1 ? `${Math.max(1, Math.round(min * 60))} sec` : minutesText(min));
