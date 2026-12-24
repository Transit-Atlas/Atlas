import Pill from './Pill';
import { CURSOR_ARROW_FORCED, PILL_COUNT } from '../../styles';

/**
 * A mode filter pill with its route count ("Subway/Metro 4"): one look for the agency card and
 * History's agency view, so the same control never drifts between them.
 * CIV-6094: a disabled pill keeps its place with no count: greyed, not clickable, its `reason` as the
 * hover title and read out with its name. It stays focusable (aria-disabled, not disabled) so keyboards
 * and screen readers reach the reason; a native disabled button would swallow the hover and the focus.
 */
export default function ModeFilterPill({ label, count, selected, onClick, title, disabled = false, reason }: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
  title?: string;
  /** Greyed out: no count, no click. */
  disabled?: boolean;
  /** Said on hover and read out when disabled (the shared copy's two wordings). */
  reason?: string;
}) {
  return (
    <Pill onClick={disabled ? undefined : onClick} selected={selected} title={disabled ? reason : title} aria-disabled={disabled || undefined} className={disabled ? `px-2 ${CURSOR_ARROW_FORCED} hover:!bg-transparent opacity-50` : 'px-2'}>
      {label}
      {!disabled && (
        /* The count in the top bar's tab style ("Live 9"): never bold (CIV-3320). */
        <span className={selected ? 'font-normal opacity-80' : PILL_COUNT}> {count}</span>
      )}
      {disabled && reason && <span className="sr-only">, {reason}</span>}
    </Pill>
  );
}
