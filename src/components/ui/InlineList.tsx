import { Fragment, type ReactNode } from 'react';

/**
 * CIV-4616 (Ryan, on the MCP call log's tool list: "why is the tools one so skinny now idgi omfg"): a comma list whose
 * items never break inside themselves (a tool name stays on one line) and wrap only between items. `minRem` keeps a
 * table column wide enough that a row of several items takes two or three lines, not six. Guard: inlineList.test.tsx.
 */
export default function InlineList({ items, minRem, limit, more }: {
  items: ReadonlyArray<{ key: string; text: ReactNode }>;
  minRem?: number;
  /** CIV-4819: show only the first `limit` items, then `more(hidden count)` as the last item. */
  limit?: number;
  more?: (hidden: number) => ReactNode;
}) {
  const hidden = limit !== undefined && more && items.length > limit ? items.length - limit : 0;
  const shown = hidden ? [...items.slice(0, limit), { key: '__more', text: more!(hidden) }] : items;
  return (
    <div style={minRem ? { minWidth: `${minRem}rem` } : undefined} data-inline-list="">
      {shown.map((item, i) => (
        <Fragment key={item.key}>
          <span className="whitespace-nowrap">{item.text}{i < shown.length - 1 ? ',' : ''}</span>
          {i < shown.length - 1 ? ' ' : ''}
        </Fragment>
      ))}
    </div>
  );
}
