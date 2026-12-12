import { FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { HOME_PATH } from '../../shared/rules/paths';
import { PAGE_NAMES } from '../../shared/pageNames';
import { ATLAS_MAP_ONE_LINE, MAP_LINK, PRODUCT_SUBHEADINGS } from '../../shared/noticeCopy';

/**
 * CIV-5224 (Ryan: cards in "multiple sizes … but pull from the same info/code/editorial"): each Atlas product's card content,
 * the one source for its words, picture and link. About's product cards read it at any size, and each product page takes
 * its title and subheading from the same entry, so the two can't drift (featureCardSizes-5224 checks). `show` follows
 * FEATURES. `picture`: none yet; the real screenshots (CIV-5116) wait on Ryan's keep-or-retake pick and ship with it.
 */
const NO_PICTURE: string | null = null;

export const PRODUCT_CARDS = {
  map: { show: true, title: PAGE_NAMES.map, line: ATLAS_MAP_ONE_LINE, link: MAP_LINK, href: HOME_PATH, picture: NO_PICTURE },
  live: { show: FEATURES.live, title: PAGE_NAMES.liveProduct, line: PRODUCT_SUBHEADINGS.live, link: `See ${PAGE_NAMES.liveProduct}`, href: FEATURE_ROUTES.liveProduct, picture: NO_PICTURE },
  studio: { show: FEATURES.studio, title: PAGE_NAMES.studioProduct, line: PRODUCT_SUBHEADINGS.studio, link: `See ${PAGE_NAMES.studioProduct}`, href: FEATURE_ROUTES.studioProduct, picture: NO_PICTURE },
  mcp: { show: FEATURES.aiAssistant, title: PAGE_NAMES.aiAssistant, line: PRODUCT_SUBHEADINGS.mcp, link: `See ${PAGE_NAMES.aiAssistant}`, href: FEATURE_ROUTES.mcpProduct, picture: NO_PICTURE },
} as const;
