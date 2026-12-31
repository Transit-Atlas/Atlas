import { describe, expect, it } from 'vitest';
import { OWN_BUSES_RANGE_ROUTES } from '../../shared/routeCardRowValue';
import { NO_BUS_CARDS, OWN_TRIPS_CARDS, UNTRUE_FIGURE_CARDS } from '../../shared/routeCardEmptyCard';
import { CODE_EXCEPTIONS } from './codeExceptions';

// CIV-4201 (#2191): every route the card reads as a range of its stretch and its own buses is a route-level exception, so
// it shows in the generated agency exceptions list with its reason, link and date. Lives under scripts/ so nothing the
// site builds imports the audit list (.vercelignore leaves scripts/ out).
describe('CARTA XP1 range exception (CIV-4201)', () => {
  it('every route in OWN_BUSES_RANGE_ROUTES is listed in the code exceptions', () => {
    for (const key of OWN_BUSES_RANGE_ROUTES) {
      const [agency] = key.split('::');
      expect(CODE_EXCEPTIONS.some(e => e.file === 'shared/routeCardRowValue.ts' && e.agency === agency && e.link != null && e.date != null), key).toBe(true);
    }
  });
});

describe('cards with no row that are read by name (CIV-6855)', () => {
  it('every card named in shared/routeCardEmptyCard.ts is listed in the code exceptions', () => {
    for (const key of [...OWN_TRIPS_CARDS, ...UNTRUE_FIGURE_CARDS, ...NO_BUS_CARDS]) {
      const [agency] = key.split('::');
      expect(CODE_EXCEPTIONS.some(e => e.file === 'shared/routeCardEmptyCard.ts' && e.agency === agency && e.link != null && e.date != null), key).toBe(true);
    }
  });
});
