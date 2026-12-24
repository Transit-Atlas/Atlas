import { useCallback, useMemo, useState } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';

/**
 * CIV-5301: Follow is on for one vehicle; it ends when its card closes (no card, no follow) or the map is dragged. One copy
 * for main Live and Studio's Live page (CIV-6003).
 */
export function useFollowVehicle(cardVehicle: Pick<LiveVehicle, 'id' | 'agencySlug'> | null) {
  const [followId, setFollowId] = useState<string | null>(null);
  const cardId = cardVehicle?.id ?? null;
  const followSlug = cardVehicle && followId === cardVehicle.id ? cardVehicle.agencySlug : null;
  const followVehicle = useMemo(() => (followSlug && followId ? { agencySlug: followSlug, id: followId } : null), [followSlug, followId]);
  const endFollow = useCallback(() => setFollowId(null), []);
  const following = followVehicle != null;
  const toggleFollow = useCallback(() => setFollowId(following ? null : cardId), [following, cardId]);
  return { followVehicle, endFollow, toggleFollow };
}
