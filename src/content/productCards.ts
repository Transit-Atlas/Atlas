import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { HOME_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import type { PageCardSize } from '../../shared/featureInventory';
import { ATLAS_MAP_ONE_LINE, MAP_LINK, PRODUCT_SUBHEADINGS } from '../../shared/noticeCopy';
import { LIVE_MAP_TITLE } from '../../shared/liveWording';

/**
 * CIV-5489 (Ryan, asked twice: "what happened to removing the word 'Atlas' from the 3 of these cards"): the cards on the home page
 * are named by the footer's short names (Map, Live, Studio, MCP), from the same sources, and Live's, Studio's and the MCP's links
 * drop "Atlas" too (the Map card keeps MAP_LINK, every map link's one wording). The product pages keep their full titles (`title`).
 */
const short = { map: PAGE_NAMES.map, live: LIVE_MAP_TITLE, studio: PAGE_NAMES.studio, mcp: PAGE_NAMES.mcp } as const;
/** CIV-5551: the product cards' links say they lead to a page about the product, not into it. */
const about = (name: string) => `About ${name}`;

/**
 * CIV-5224 (Ryan: cards in "multiple sizes … but pull from the same info/code/editorial"): each Atlas product's card content,
 * the one source for its words, picture and link. About's product cards read it at any size, and each product page takes
 * its title and subheading from the same entry, so the two can't drift (featureCardSizes-5224 checks). `show` follows
 * FEATURES. `crop`: the product's Mini crop (CIV-5116, Ryan: "otion 1 and 2 be available depending on what u need on the
 * page"), shown only where the page's PAGE_CARD_SIZE picks 'crop'; productCardPicture reads that switch.
 */
const crop = (key: string) => `/assets/cards/product-${key}-crop`;

export const PRODUCT_CARDS = {
  map: { show: true, title: PAGE_NAMES.map, cardTitle: short.map, line: ATLAS_MAP_ONE_LINE, link: MAP_LINK, href: HOME_PATH, crop: crop('map') },
  live: { show: FEATURES.live, title: PAGE_NAMES.liveProduct, cardTitle: short.live, line: PRODUCT_SUBHEADINGS.live, link: about(short.live), href: FEATURE_ROUTES.liveProduct, crop: crop('live') },
  studio: { show: FEATURES.studio, title: PAGE_NAMES.studioProduct, cardTitle: short.studio, line: PRODUCT_SUBHEADINGS.studio, link: about(short.studio), href: FEATURE_ROUTES.studioProduct, crop: crop('studio') },
  mcp: { show: FEATURES.aiAssistant, title: PAGE_NAMES.aiAssistant, cardTitle: short.mcp, line: PRODUCT_SUBHEADINGS.mcp, link: about(short.mcp), href: FEATURE_ROUTES.mcpProduct, crop: crop('mcp') },
} as const;

/** The picture a product card shows on a page: its picture on a Full card (CIV-5752) or where a Mini page picks 'crop'
 *  (PAGE_CARD_SIZE), else none. The crops have no phone version, so FeatureCard shows the desktop one there too. */
export const productCardPicture = (card: { crop: string }, size: PageCardSize): string | null =>
  size.size === 'full' || size.picture === 'crop' ? card.crop : null;
