import Card from '../../components/ui/Card';
import { CardSectionLabel } from '../../components/Interval/cardUi';
import SplitBar from '../../components/charts/SplitBar';
import { usePanelSections } from '../live/components/panelSections';
import { STUDIO_GLANCE as G } from '../../../shared/liveWording';
import { percentText } from '../../../shared/numberText';
import type { AgencySummary } from '../../../shared/liveAgency';
import { weekForBand, type DashboardBand } from '../../../shared/liveDashboard';
import { agencyWeekScope } from '../../utils/liveAgencyKpi';
import { FIGURE_SCOPE_HEAD } from '../live/components/FiguresCard';

/**
 * CIV-1878: Studio Live's opening lines, from the Live data (Ryan's pick, the mockup's words): this week's departures split
 * between on time and more than 5½ min late (the shared late definition) in the split bar the research pages use. The
 * count of recorded routes sits beside the Live tab's name instead, as History's count does (CIV-2193).
 */
export default function LiveGlance({ s, band }: { s: AgencySummary; band: DashboardBand }) {
  const sections = usePanelSections();
  // CIV-2929 (Ryan, 2026-11-27, picked 1: "The bar follows the time of day like the table, titled 'All routes · Evening'"):
  // the picked time of day's week, the same figures and heading as the week table under it, so both show the same %.
  const late = weekForBand(s.weekly, band)?.thisWeek.late;
  const title = agencyWeekScope(band);
  // CIV-5552 (Editorial under CIV-4304): the legend says just "late"; the limit is stated once, in the card's Late footnote
  // (lateCardNote, CIV-2222), not here as well (Ryan: "we state the same thing twice").
  const lateLabel = G.lateShort;
  const lateShare = late && late.n > 0 ? late.share : null;
  const lateText = lateShare != null ? percentText(lateShare) : null;
  // The two parts add up to 100: on time is what is left of the rounded late share.
  const onTimeText = lateShare != null ? percentText(1 - Math.round(lateShare * 100) / 100) : null;
  const bar = lateShare != null ? [
    { key: 'onTime', value: 1 - lateShare, fill: 'var(--strip-delay-0)', sentence: `${onTimeText} ${G.onTime}`, legend: <span><span className="font-black">{onTimeText}</span> {G.onTime}</span> },
    { key: 'late', value: lateShare, fill: 'var(--strip-delay-1)', sentence: `${lateText} ${lateLabel}`, legend: <span><span className="font-black">{lateText}</span> {lateLabel}</span> },
  ] : null;
  if (!bar) return null;
  const splitBar = <SplitBar segments={bar} label={`${title}: ${onTimeText} ${G.onTime}, ${lateText} ${lateLabel}`} />;
  // CIV-3098: inside Studio's panel, a section of the panel under the shared section heading, with no box.
  // CIV-5554 (Ryan: "it literally says 'All routes · Evening' twice"): inside the agency card this is the one place that names
  // the scope and time of day, over all the week's figures; the card's head is the main map's.
  if (sections) return <section aria-label={title} className="mb-2 min-w-0"><CardSectionLabel>{title}</CardSectionLabel>{splitBar}</section>;
  return (
    <Card as="section" tone="surface" aria-label={title} className="mb-3 px-3 py-2.5 text-sm">
      <p className={`m-0 ${FIGURE_SCOPE_HEAD}`}>{title}</p>
      {splitBar}
    </Card>
  );
}
