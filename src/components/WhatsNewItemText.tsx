import type { WhatsNewItem } from '../../shared/whatsNew';

import Tag from './ui/Tag';
import { NEW_TAG, UPDATED_TAG } from '../../shared/noticeCopy';
import { BETA_TAG } from '../../shared/siteMode';

/** One what's-new bullet: bold lead, colon, short clause, then "New" / "Updated" / "Beta" tags with a real space before them. */
export function WhatsNewItemText({ item, tagClass = 'text-xs', leadClass = 'font-black', hideNew = false }: { item: WhatsNewItem; tagClass?: string; /** Weight of the lead; the what's-new panel uses a regular weight so its version heading stands out. */ leadClass?: string; /** The what's-new panel's name already says it, so it drops the New pills. */ hideNew?: boolean }) {
  return (
    <>
      {item.lead && <><strong className={`${leadClass} text-[var(--text-primary)]`}>{item.lead}</strong>: </>}
      {item.text}
      {item.isNew && !hideNew && <>{' '}<Tag tone="accent" className={`${tagClass} ml-1`}>{NEW_TAG}</Tag></>}
      {item.updated && <>{' '}<Tag tone="accent" className={`${tagClass} ml-1`}>{UPDATED_TAG}</Tag></>}
      {item.beta && <>{' '}<Tag tone="accent" className={`${tagClass} ml-1`}>{BETA_TAG}</Tag></>}
    </>
  );
}
