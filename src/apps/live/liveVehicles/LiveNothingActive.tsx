import type { OpenInfoFn } from '../../../components/InfoPanel';
import Tag from '../../../components/ui/Tag';
import { PANEL_SECTION_HEAD } from '../../../styles';
import { LIVE_COVERED_ROUTES_HEADING } from '../../../../shared/noticeCopy';
import { BrowseLiveAgenciesLink } from '../components/LiveCityList';
import { LiveNoneActive } from './LiveListEmpty';

interface Props {
  monitoredRoutes: { key: string; label: string; agencyName: string }[];
  onInfoOpen?: OpenInfoFn;
}

export function LiveNothingActive({ monitoredRoutes, onInfoOpen }: Props) {
  return (
                <>
                  <LiveNoneActive />
                  {monitoredRoutes.length > 0 && (
                    <>
                      <div className={`${PANEL_SECTION_HEAD} border-t border-[var(--border-primary)]`}>
                        {LIVE_COVERED_ROUTES_HEADING}
                      </div>
                      <div className="flex flex-wrap gap-1.5 px-4 pb-3">
                        {monitoredRoutes.map(r => (
                          <Tag key={r.key} size="md">{r.agencyName} {r.label}</Tag>
                        ))}
                      </div>
                    </>
                  )}
                  <BrowseLiveAgenciesLink onInfoOpen={onInfoOpen} />
                </>
  );
}
