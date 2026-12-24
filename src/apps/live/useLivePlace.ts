import { useLocation } from 'react-router';
import { parseLivePath } from '../../../shared/urlSchema';

/** CIV-6349: a Live report page's agency and route, read through urlSchema's one Live reader, not by each page. */
export function useLivePlace(): { agency: string; route: string } {
  const { pathname } = useLocation();
  const place = parseLivePath(pathname);
  return { agency: place?.agency ?? '', route: place?.route ?? '' };
}
