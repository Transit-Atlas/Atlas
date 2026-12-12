import AppLink from './AppLink';
import Tag from './Tag';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { HOVER_TRANSITION } from '../../styles';

/** A tag that opens its page (pointer and hover as the shared pills), or a plain tag where there is no page to open. */
/** `title`: a reason shown on hover (CIV-2121: why WMATA's MCP tag reads "Removed"). */
export interface TagListItem { label: string; to?: string; title?: string }

/**
 * CIV-2003: a table cell's small tags (the agencies page's Tag), on one line where the column has room; a dash when none
 * apply. Studio's Coverage table lists each agency's views this way. #1816: past the column's width they wrap inside it,
 * right-aligned, rather than running over the next column.
 */
export default function TagList({ tags }: { tags: readonly TagListItem[] }) {
  return tags.length === 0
    ? <>{MISSING_VALUE}</>
    : <span className="inline-flex flex-wrap justify-end gap-1 whitespace-nowrap">
        {tags.map(p => p.to
          ? <AppLink key={p.label} to={p.to}><Tag size="inline" title={p.title} className={`hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] ${HOVER_TRANSITION}`}>{p.label}</Tag></AppLink>
          : <Tag key={p.label} size="inline" title={p.title}>{p.label}</Tag>)}
      </span>;
}
