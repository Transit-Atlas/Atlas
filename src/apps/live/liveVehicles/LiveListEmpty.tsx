import PanelEmpty from '../../../components/ui/PanelEmpty';
import { CardHelpNotice } from '../../../components/Interval/cardUi';
import { LIVE_NOTHING_ACTIVE, LIVE_NOTHING_ACTIVE_HINT, loadingText } from '../../../../shared/noticeCopy';

/** Live's list while its vehicles are on their way, on Live and Studio's Live. */
export function LiveListLoading() {
  return <PanelEmpty kind="loading">{loadingText('live vehicles')}</PanelEmpty>;
}

/** Live's words for a feed that answered with no vehicle out, on Live and Studio's Live. */
export function LiveNoneActive() {
  return <PanelEmpty detail={<CardHelpNotice message={LIVE_NOTHING_ACTIVE_HINT} />}>{LIVE_NOTHING_ACTIVE}</PanelEmpty>;
}
