import { createContext, useContext } from 'react';
import type { OpenInfoFn } from '../../components/InfoPanel';

/**
 * CIV-6048: what opens App's About panel, for a card's "Learn more" in Studio. The shared route card shows its notes (such as
 * "This route's weekday schedules vary by day") only where it has this, so Studio's Live left them out and main Live didn't.
 */
const StudioInfoContext = createContext<OpenInfoFn | undefined>(undefined);
export const StudioInfoProvider = StudioInfoContext.Provider;
export const useStudioInfo = () => useContext(StudioInfoContext);
