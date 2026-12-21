import type { ButtonHTMLAttributes, ElementType } from 'react';
import { APP_TAB_ACTIVE, APP_TAB_INACTIVE, CONTROL_ACTIVE, CONTROL_INACTIVE, CONTROL_INACTIVE_OUTLINED, CURSOR_ARROW, CURSOR_ARROW_WHEN_DISABLED, FILTER_OPTION, HOVER_TRANSITION } from '../../styles';

/** The segment pills' height (day / time / frequency groups). */
export const PILL_SEGMENT_HEIGHT = 'h-7';
const SEGMENT = `${PILL_SEGMENT_HEIGHT} px-2.5 flex items-center justify-center text-xs font-bold rounded-full border ${HOVER_TRANSITION}`;
const OUTLINE = `border-[var(--border-primary)] text-[var(--text-dim)] hover:text-[var(--text-primary)] hover:border-[var(--accent-border)] disabled:opacity-30 ${CURSOR_ARROW_WHEN_DISABLED}`;

interface PillProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** Render as another element, such as a link ("a"), keeping the pill look. Defaults to a button. */
  as?: ElementType;
  href?: string;
  /** A submit button inside a form (default: a plain button). */
  submit?: boolean;
  /**
   * Selected state; sets aria-pressed. Leave undefined for a plain action pill. CIV-4725: a "control" pill given
   * selected={false} is an unselected option in a group and is outlined with no fill, so only the selected option reads as
   * filled; a "control" pill with no selected prop is an action and keeps its fill.
   */
  selected?: boolean;
  /**
   * glass: floats over the map or in a filter row (same surface as the app tabs).
   * control: flat in-panel option (CONTROL_ACTIVE / CONTROL_INACTIVE).
   * outline: neutral bordered action such as "All" / "None"; shows the shared selected tint if `selected` is set.
   * Every tone's selected state comes from the --control-active-* tokens (flat tonal tint, full-strength text).
   */
  tone?: 'glass' | 'control' | 'outline';
  /** option: compact py-0.5 pill. segment: h-7 button used in day / time / frequency groups. */
  size?: 'option' | 'segment';
}

/** Compact option pill (text-xs, rounded-full). One component for the filter, option and bulk-action pills. */
export default function Pill({ as: Tag = 'button', submit = false, selected: selectedProp, tone = 'control', size = 'option', className = '', ...rest }: PillProps) {
  const selected = selectedProp ?? false;
  const state = tone === 'outline' ? (selected ? CONTROL_ACTIVE : OUTLINE)
    : tone === 'glass' ? (selected ? APP_TAB_ACTIVE : APP_TAB_INACTIVE)
    : (selected ? CONTROL_ACTIVE : selectedProp === false ? CONTROL_INACTIVE_OUTLINED : CONTROL_INACTIVE);
  // A pill that is not a button (and has no link or click of its own) is not clickable: the normal arrow, never a text cursor.
  const interactive = Tag === 'button' || rest.href != null || rest.onClick != null;
  return (
    <Tag
      {...(Tag === 'button' ? { type: submit ? 'submit' : 'button', 'aria-pressed': tone === 'outline' && !selected ? undefined : selected } : {})}
      className={`${size === 'segment' ? SEGMENT : FILTER_OPTION} ${state}${interactive ? '' : ` ${CURSOR_ARROW}`} ${className}`.trim()}
      {...rest}
    />
  );
}

/** A row in a top-bar chip's dropdown (ChipMenu), filled where it is the current choice: the control option's colours. */
export const chipRowClass = (active: boolean) =>
  `w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-bold ${HOVER_TRANSITION} border text-left min-w-0 ${active ? CONTROL_ACTIVE : CONTROL_INACTIVE}`;
