import type { HTMLAttributes } from 'react';

/** The accent tag is the same at every size: tight around the word, text size from the caller. */
const ACCENT = 'inline-block rounded-full border border-[var(--accent-border)] px-1.5 py-px font-bold leading-tight text-[var(--accent)] align-middle';

const TONES = {
  /** Grey label next to a name ("Live", "History", "Vehicles"). */
  quiet: {
    sm: 'rounded-full border bg-[var(--control-inactive-bg)] border-[var(--control-inactive-border)] text-[var(--text-muted)] px-1.5 py-0.5 text-xs font-medium',
    md: 'rounded-full border bg-[var(--control-inactive-bg)] border-[var(--control-inactive-border)] text-[var(--control-inactive-fg)] px-2.5 py-0.5 text-xs font-bold',

    /** CIV-5528 (Ryan picked 2: "a smsaller pill even like these are huge and ugly"): a small pale marker with no border, beside a name in a table. */
    faint: 'inline-block rounded-full bg-[var(--control-inactive-bg)] text-[var(--text-dim)] px-1.5 text-xs font-medium leading-tight align-middle',
    /** As tight around the word as the accent tags, for a tag at the end of a line of text (agency list, CIV-967). */
    inline: 'inline-block rounded-full border bg-[var(--control-inactive-bg)] border-[var(--control-inactive-border)] text-[var(--text-muted)] px-1.5 py-px text-xs font-medium leading-tight align-baseline',
  },
  /** Accent outline that sits in running text ("New", "Beta"). The text size comes from the caller. */
  accent: {
    sm: ACCENT,
    md: ACCENT,

    /** The accent tags are already tight. */
    inline: ACCENT,
    faint: ACCENT,
  },
} as const;

interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: keyof typeof TONES;
  /** sm: the small label beside a name. md: the roomier static chip (Live vehicle lists). inline: tight, for the end of a text line. */
  size?: 'sm' | 'md' | 'inline' | 'faint';
}

/** Small rounded label. The one component for every tag, so "Live" and "New" look the same on every screen. */
export default function Tag({ tone = 'quiet', size = 'sm', className = '', ...rest }: TagProps) {
  return <span className={`${TONES[tone][size]} ${className}`.trim()} {...rest} />;
}
