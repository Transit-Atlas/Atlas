import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { HOME_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import type { PageCardSize } from '../../shared/featureInventory';
import { ATLAS_MAP_ONE_LINE, MAP_LINK, PRODUCT_SUBHEADINGS } from '../../shared/noticeCopy';

/**
 * CIV-5224 (Ryan: cards in "multiple sizes … but pull from the same info/code/editorial"): each Atlas product's card content,
 * the one source for its words, picture and link. About's product cards read it at any size, and each product page takes
 * its title and subheading from the same entry, so the two can't drift (featureCardSizes-5224 checks). `show` follows
 * FEATURES. `crop`: the product's Mini crop (CIV-5116, Ryan: "otion 1 and 2 be available depending on what u need on the
 * page"), shown only where the page's PAGE_CARD_SIZE picks 'crop'; productCardPicture reads that switch.
 */
const crop = (key: string) => `/assets/cards/product-${key}-crop`;

export const PRODUCT_CARDS = {
  map: { show: true, title: PAGE_NAMES.map, line: ATLAS_MAP_ONE_LINE, link: MAP_LINK, href: HOME_PATH, crop: crop('map') },
  live: { show: FEATURES.live, title: PAGE_NAMES.liveProduct, line: PRODUCT_SUBHEADINGS.live, link: `See ${PAGE_NAMES.liveProduct}`, href: FEATURE_ROUTES.liveProduct, crop: crop('live') },
  studio: { show: FEATURES.studio, title: PAGE_NAMES.studioProduct, line: PRODUCT_SUBHEADINGS.studio, link: `See ${PAGE_NAMES.studioProduct}`, href: FEATURE_ROUTES.studioProduct, crop: crop('studio') },
  mcp: { show: FEATURES.aiAssistant, title: PAGE_NAMES.aiAssistant, line: PRODUCT_SUBHEADINGS.mcp, link: `See ${PAGE_NAMES.aiAssistant}`, href: FEATURE_ROUTES.mcpProduct, crop: crop('mcp') },
} as const;

/** The picture a product card shows on a page: its crop where the page picks 'crop' (PAGE_CARD_SIZE), else none. */
export const productCardPicture = (card: { crop: string }, size: PageCardSize): string | null =>
  size.size === 'mini' && size.picture === 'crop' ? card.crop : null;
