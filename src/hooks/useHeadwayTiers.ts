import { getHeadwayTiers } from '../../shared/colors';
import { useColorMode } from './useColorMode';

/** The frequency tiers (limit, colour, label) in the palette for the person's colour-vision setting. Every legend reads this, so a legend never disagrees with the map. */
export function useHeadwayTiers({ darkMap = false }: { /** The dark map's key: its lighter Infrequent (CIV-6343). */ darkMap?: boolean } = {}) {
  return getHeadwayTiers(useColorMode(), darkMap);
}
