import type { ReactNode } from 'react';
import ListRow from './ListRow';
import AgencyName from './AgencyName';
import { AGENCY_LIST_PRIMARY, CURSOR_ARROW, LIST_REGION_HEAD } from '../../styles';

/**
 * The agency browser list: region sections of agency rows. The About panel's agency list and
 * History's agency chooser both draw it with these, so the two lists can't drift apart.
 */
export function AgencyList({ children }: { children: ReactNode }) {
  return <div className="py-2">{children}</div>;
}

/** One region's heading and its agency rows. */
export function AgencyRegionSection({ region, compact = false, children }: { region: string; /** The tight padding of a dropdown list (the Agencies filter). */ compact?: boolean; children: ReactNode }) {
  return (
    <div>
      <p className={compact ? LIST_REGION_HEAD.replace('px-5 pt-3 pb-1', 'px-2 pt-2 pb-0.5') : LIST_REGION_HEAD}>{region}</p>
      {children}
    </div>
  );
}

/**
 * One agency row: its name (and place), an optional second line (`detail`, e.g. History's route
 * count) and optional tags on the right (`tags`). Without `onClick` it is a plain row, not a button (the Live button's
 * list, CIV-3237).
 */
export function AgencyListRow({ primary, secondary, title, detail, tags, onClick }: {
  primary: string;
  secondary?: string;
  title?: string;
  detail?: ReactNode;
  tags?: ReactNode;
  onClick?: () => void;
}) {
  const name = (
    <span className={AGENCY_LIST_PRIMARY} title={title}>
      <AgencyName primary={primary} secondary={secondary} />
    </span>
  );
  return (
    <ListRow variant="agency" {...(onClick ? { onClick } : { as: 'div', className: CURSOR_ARROW })}>
      {detail != null ? (
        <span className="min-w-0">
          {name}
          <span className="block text-xs text-[var(--text-muted)]">{detail}</span>
        </span>
      ) : name}
      {/* CIV-5338: the tags sit in one text line's height, so a row with a Live or History tag is no taller than one without. */}
      {tags && <div className="flex h-4 items-center gap-1.5 shrink-0 ml-2">{tags}</div>}
    </ListRow>
  );
}
