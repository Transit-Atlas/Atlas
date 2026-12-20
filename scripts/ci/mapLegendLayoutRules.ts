/** CIV-4908 / CIV-4909: what the map key's layout check measures, kept apart from the browser so a unit test runs it. */
type Box = { left: number; right: number; top: number; bottom: number };
export interface LegendBoxes { card: Box; /** The pill the colours fill (CIV-4910). */ pill: Box; /** True when a colour, or the box holding them, has rounded corners of its own. */ rounded: boolean; steps: Box[]; numbers: (Box & { text: string })[]; viewportWidth: number }

/** Half a pixel of rounding either way. */
const SLACK = 0.5;

/** Every problem found: a number outside its own colour or out of line with the others, or anything outside the card or the screen. Empty when the key is right. */
export function legendLayoutProblems(b: LegendBoxes): string[] {
  const out: string[] = [];
  if (b.steps.length !== b.numbers.length || !b.steps.length) out.push(`${b.steps.length} colours but ${b.numbers.length} numbers`);
  // CIV-4910: each number sits inside its own colour, and all are aligned the same way (left or right) within them.
  b.numbers.forEach((n, i) => {
    const s = b.steps[i];
    if (!s) return;
    if (n.left < s.left - SLACK || n.right > s.right + SLACK || n.top < s.top - SLACK || n.bottom > s.bottom + SLACK) out.push(`"${n.text}" is not inside its colour`);
  });
  const pairs = b.numbers.map((n, i) => ({ n, s: b.steps[i] })).filter(p => p.s);
  const same = (xs: number[]) => xs.length < 2 || Math.max(...xs) - Math.min(...xs) <= 1;
  if (pairs.length && !same(pairs.map(p => p.n.left - p.s.left)) && !same(pairs.map(p => p.s.right - p.n.right))) out.push('the numbers are not all aligned the same way in their colours');
  for (const x of [...b.steps, ...b.numbers]) {
    if (x.left < b.card.left - SLACK || x.right > b.card.right + SLACK || x.bottom > b.card.bottom + SLACK) { out.push('the card does not wrap the bar and the numbers'); break; }
  }
  // CIV-4910 (Ryan: "not a pill in pill format ... but for them to be the size of the pill"): the colours fill it.
  if (b.steps.some(s => Math.abs(s.top - b.pill.top) > SLACK || Math.abs(s.bottom - b.pill.bottom) > SLACK)) out.push('the colours are shorter than the pill');
  if (b.steps.length && Math.abs(b.steps[b.steps.length - 1].right - b.pill.right) > SLACK) out.push("the last colour stops short of the pill's right end");
  if (b.steps.some((s, i) => i > 0 && Math.abs(s.left - b.steps[i - 1].right) > SLACK)) out.push('there is a gap between two colours');
  if (b.rounded) out.push('the colours have rounded ends of their own');
  if (b.card.left < -SLACK || b.card.right > b.viewportWidth + SLACK) out.push('the card runs off the screen');
  return out;
}
