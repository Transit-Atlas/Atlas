import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { HOME_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { ATLAS_MAP_ONE_LINE, MAP_LINK, PRODUCT_SUBHEADINGS } from '../../shared/noticeCopy';
import { featureCardAsset } from '../components/FeatureCard';

/**
 * CIV-5224 (Ryan: cards in "multiple sizes … but pull from the same info/code/editorial"): each Atlas product's card content,
 * the one source for its words, picture and link. About's product cards read it at any size, and each product page takes
 * its title and subheading from the same entry, so the two can't drift (featureCardSizes-5224 checks). `show` follows
 * FEATURES; the pictures are FeatureCardPicture's desktop and phone files (CIV-5116).
 */
/** The kind tag a product card shows at Compact, where the research tile it is drawn as always shows one (its research
 * kinds are Map, Story and Data). Not Ryan's word: listed under "Not asked for" on CIV-5224. */
export const PRODUCT_CARD_KIND = 'Product';

export const PRODUCT_CARDS = {
  map: { show: true, title: PAGE_NAMES.map, line: ATLAS_MAP_ONE_LINE, link: MAP_LINK, href: HOME_PATH, picture: '/assets/cards/map-route' },
  live: { show: FEATURES.live, title: PAGE_NAMES.liveProduct, line: PRODUCT_SUBHEADINGS.live, link: `See ${PAGE_NAMES.liveProduct}`, href: FEATURE_ROUTES.liveProduct, picture: '/assets/cards/live' },
  studio: { show: FEATURES.studio, title: PAGE_NAMES.studioProduct, line: PRODUCT_SUBHEADINGS.studio, link: `See ${PAGE_NAMES.studioProduct}`, href: FEATURE_ROUTES.studioProduct, picture: '/assets/cards/studio' },
  mcp: { show: FEATURES.aiAssistant, title: PAGE_NAMES.aiAssistant, line: PRODUCT_SUBHEADINGS.mcp, link: `See ${PAGE_NAMES.aiAssistant}`, href: FEATURE_ROUTES.mcpProduct, picture: featureCardAsset('card-mcp-ask') },
} as const;
