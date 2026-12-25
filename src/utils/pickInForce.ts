/**
 * CIV-7377, CIV-7384: a pill pick is kept while the time or day changes, but it filters only where it has something left.
 * Else none, so the card shows everything again: it went blank, or said "No routes loaded yet", often with no pill to clear.
 */
export function pickInForce<K>(picked: K | null, hasSomething: (pick: K) => boolean): K | null {
  return picked != null && hasSomething(picked) ? picked : null;
}
