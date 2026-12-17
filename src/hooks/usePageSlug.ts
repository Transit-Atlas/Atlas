import { useLocation } from 'react-router';
import { parsePageSlug } from '../../shared/urlSchema';

/** CIV-6349: an agency, area or region page's slug from its address, read through urlSchema's one reader, not by each page. */
export function usePageSlug(prefix: string): string | undefined {
  return parsePageSlug(useLocation().pathname, prefix) ?? undefined;
}
