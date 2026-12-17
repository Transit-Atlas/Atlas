/**
 * CIV-5550: how every card on Atlas's own pages gets its colour, one system rather than order or chance (Ryan: "we need to have
 * some system with how we decide each card's colour rathr than just having it be random"; "I liked the old pastel colours").
 *
 * The rule:
 * 1. The palette is the old pastels only: the frequency colours as pale tints, green, light green, amber, orange, brown (PASTELS,
 *    from useHeadwayTiers(), so every colour-vision setting agrees), plus the pale grey. No other card colours (Card's cardTint mixes them).
 * 2. Each product owns one pastel and keeps it on every page it appears on (PRODUCT_PASTEL): Map green, Live amber, Studio orange,
 *    MCP brown. Map and Live no longer share the greens.
 * 3. A page's feature cards start from its product's pastel and take the next pastel in PASTELS' order for each card after, so two
 *    cards side by side never share a tint (PAGE_PRODUCT names each page's product).
 * 4. A card for something not built yet (Beta) is pale grey, so the colour tells planners what's real today (CIV-1873); the next
 *    built card carries on the order as if the grey card weren't there.
 * 5. Cards that aren't a product or feature take the next pastel after the card above them (Request a demo); the home page's three
 *    question cards keep their own three (QUESTION_TIERS, CIV-1789).
 * Pages never pick a tier or type a colour; they ask here (cardColoursGuard-5550).
 */
type Tiers = ReadonlyArray<{ color: string }>;
type Product = 'map' | 'live' | 'studio' | 'mcp';

/** The pastels in their fixed order: the frequency tiers' indexes, best first, never the Infrequent grey (the last tier). */
export const PASTELS = [0, 1, 2, 3, 4] as const;
/** Rule 2: each product's own pastel (an index into the tiers). */
export const PRODUCT_PASTEL: Record<Product, (typeof PASTELS)[number]> = { map: 0, live: 2, studio: 3, mcp: 4 };
/** Rule 3: the product whose pastel a page's feature cards start from. Not asked for: Planners starts at Studio's, Researchers at Map's. */
export const PAGE_PRODUCT = { planners: 'studio', researchers: 'map', live: 'live', studio: 'studio', mcp: 'mcp', map: 'map' } as const satisfies Record<string, Product>;

/** CIV-1789 (Ryan's pick): the home page's question cards, best, middle and worse frequency tints. */
export const QUESTION_TIERS = [0, 2, 3] as const;

const grey = (tiers: Tiers): string => tiers[tiers.length - 1].color;

/** Rule 2: a product's own pastel. */
export const productColour = (tiers: Tiers, product: Product): string => tiers[PRODUCT_PASTEL[product]].color;
/** Rule 2: the home page's product cards, each in its product's pastel. */
export const productCardColours = (tiers: Tiers, products: readonly Product[]): string[] => products.map(p => productColour(tiers, p));
/** Rule 5: the Compare card beside them takes the next pastel after the last question card (CIV-6351). */
export const compareCardColour = (tiers: Tiers): string => tiers[PASTELS[PASTELS.indexOf(QUESTION_TIERS[QUESTION_TIERS.length - 1]) + 1]].color;
/** The question cards' colours (QUESTION_TIERS). */
export const questionCardColours = (tiers: Tiers): string[] => QUESTION_TIERS.map(i => tiers[i].color);

/**
 * Rules 3 to 5: a page's cards in page order, from its product's pastel, each built card the next pastel, a Beta card grey; a last
 * non-feature card (Request a demo) passed as not beta takes the next pastel too.
 */
export function featureCardColours(tiers: Tiers, beta: readonly boolean[], product: Product): string[] {
  const start = PASTELS.indexOf(PRODUCT_PASTEL[product]);
  let built = 0;
  return beta.map(isBeta => (isBeta ? grey(tiers) : tiers[PASTELS[(start + built++) % PASTELS.length]].color));
}
