import { useEffect } from 'react';
/**
 * CIV-5327: the temporary features page Ryan asked for, to decide where each feature appears. Every row comes from
 * shared/featureInventory.ts, the one list product pages are to read their lines from later. Dev server only.
 */
import DocsPageLayout from '../components/ui/DocsPageLayout';
import SortableDataTable, { type SortableColumn } from '../components/ui/SortableDataTable';
import ScrollX from '../components/ui/ScrollX';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import { FEATURE_INVENTORY_COPY as C, FEATURES_INVENTORY, featurePageName, type Feature, type FeaturePage } from '../../shared/featureInventory';
import { tabTitle } from '../../shared/pageNames';

const pages = (list: readonly FeaturePage[]) => (list.length ? list.map(featurePageName).join(', ') : C.noPage);

const COLUMNS: SortableColumn<Feature>[] = [
  { key: 'feature', header: C.columns.feature, width: 14, rowHeader: true, className: 'font-normal', align: 'left', cell: f => f.name },
  { key: 'state', header: C.columns.state, align: 'left', className: 'whitespace-nowrap', cell: f => C.states[f.state] },
  { key: 'today', header: C.columns.today, align: 'left', cell: f => pages(f.today) },
  { key: 'home', header: C.columns.home, align: 'left', cell: f => (f.home ? featurePageName(f.home) : C.noPage) + (f.homeNote ? ` (${f.homeNote})` : '') },
  { key: 'also', header: C.columns.also, align: 'left', cell: f => pages(f.also) },
  { key: 'benefit', header: C.columns.benefit, align: 'left', grow: true, narrowHide: true, cell: f => f.benefit ?? <span className="text-[var(--text-muted)]">{C.noBenefit}</span> },
];

export default function InternalFeaturesPage() {
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      <ScrollX className="mt-6">
        <SortableDataTable columns={COLUMNS} rows={FEATURES_INVENTORY} rowKey={f => f.key} />
      </ScrollX>
    </DocsPageLayout>
  );
}
