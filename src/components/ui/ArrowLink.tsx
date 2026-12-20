import type { ComponentPropsWithoutRef, ElementType } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import AppLink from './AppLink';

/**
 * CIV-6078 (Ryan, of "Go to Atlas →": "it looks skinnier now"): the arrow's line in px, by its size in rem. It's drawn at the
 * weight it had at the old 14px root (lucide's 2 units in a 24-unit box), so the computer's smaller root (CIV-5394) shrinks the
 * arrow without thinning its line beside bold text.
 */
const FULL_ROOT_PX = 14;
const arrowLinePx = (rem: number) => Math.round((rem * FULL_ROOT_PX * 2 / 24) * 100) / 100;

const TONES = {
  /** A call to action on a page: accent, bold, with an underline on hover. */
  page: { link: 'inline-flex items-center gap-2 text-sm font-black text-[var(--accent)] hover:underline', icon: 'h-4 w-4', rem: 1 },
  /** A link inside a line of text, a panel or a card: accent, regular weight. */
  inline: { link: 'inline-flex items-center gap-1 text-sm text-[var(--accent)] hover:underline', icon: 'h-3.5 w-3.5', rem: 0.875 },
  /** A link in the site header: takes the surrounding colour and darkens on hover. */
  quiet: { link: 'inline-flex items-center gap-1 hover:text-[var(--text-primary)]', icon: 'h-3.5 w-3.5', rem: 0.875 },
} as const;

type ArrowLinkProps<T extends ElementType> = {
  /** What it renders as: a link (default), a button, react-router's Link, OutboundLink, or a span inside a card that is itself a link. */
  as?: T;
  tone?: keyof typeof TONES;
  /** xs is the small text of side panels and cards. */
  size?: 'sm' | 'xs';
  /** The arrow slides right when a parent with `group` is hovered (for a span inside a clickable card). */
  nudge?: boolean;
  /** Points left, before the text ("back" links). */
  back?: boolean;
  /** Link to another site or open an outside page: the arrow is the shared external-link icon. */
  external?: boolean;
  /** Text that may wrap: drawn inline so the arrow follows the last word instead of sitting beside the block. */
  wrap?: boolean;
} & Omit<ComponentPropsWithoutRef<T>, 'as'>;

/** Text with an arrow: the one "go here" link, so it looks and behaves the same on every page and panel. */
export default function ArrowLink<T extends ElementType = 'a'>(props: ArrowLinkProps<T>) {
  const { as, tone = 'page', size, nudge = false, back = false, external = false, wrap = false, className = '', children, ...rest } = props as {
    as?: ElementType; tone?: keyof typeof TONES; size?: 'sm' | 'xs'; nudge?: boolean; back?: boolean; external?: boolean; wrap?: boolean; className?: string; children?: React.ReactNode; [attr: string]: unknown;
  };
  // A plain link to a page of Atlas opens through the router (CIV-1838); AppLink keeps outside, mailto and new-tab links plain.
  const plainHref = !as && typeof rest.href === 'string' ? rest.href : null;
  if (plainHref != null) { delete rest.href; rest.to = plainHref; }
  const Tag: ElementType = as ?? (plainHref != null ? AppLink : 'a');
  const t = TONES[tone];
  const xs = size === 'xs';
  const Icon = external ? ExternalLink : back ? ArrowLeft : ArrowRight;
  const sized = xs ? t.link.replace('text-sm', 'text-xs') : t.link;
  // A wrapping link flows as text (display inline): a button is inline-block by default, which gave a Learn more on its own
  // line a taller line box than the sentence's (Ryan: "why does the line break seem bigger than usual here", CIV-5473).
  const linkClass = wrap ? `inline ${sized.replace(/^inline-flex items-center gap-\d /, '')}` : sized;
  const icon = (
    <Icon strokeWidth={arrowLinePx(xs ? 0.75 : t.rem)} className={`[&>*]:[vector-effect:non-scaling-stroke] ${xs ? 'h-3 w-3' : t.icon}${wrap ? ` inline-block align-[-2px] ${back ? 'mr-1' : 'ml-1'}` : ''}${nudge ? ' transition-transform group-hover:translate-x-1' : ''}`} aria-hidden="true" />
  );
  return (
    <Tag className={`${linkClass} ${className}`.trim()} {...(Tag === 'button' ? { type: 'button' } : {})} {...rest}>
      {wrap && !back && typeof children === 'string' && children.includes(' ') ? (
        // Keep the arrow with the last word so it never wraps onto a line by itself.
        <>{children.slice(0, children.lastIndexOf(' ') + 1)}<span className="whitespace-nowrap">{children.slice(children.lastIndexOf(' ') + 1)}{icon}</span></>
      ) : (
        <>
          {back && icon}
          {children}
          {!back && icon}
        </>
      )}
    </Tag>
  );
}
