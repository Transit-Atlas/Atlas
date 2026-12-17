/**
 * A picture with a light and a dark version; CSS shows the current theme's (index.css, .theme-light-only), and
 * `lazy` keeps the hidden one from downloading (CIV-6129: a lazy picture that isn't drawn is never fetched). Decorative: the text beside it says what it shows. One component for About and the For Transit Planners page (CIV-1754).
 * `phone`: the picture also has a smaller phone version (`${base}-phone-light`), which phones download instead (CIV-6294).
 */
export default function ThemedPicture({ base, ext, className, phone = false }: { base: string; ext: string; className: string; phone?: boolean }) {
  const picture = (theme: 'light' | 'dark') => {
    const shown = `theme-${theme}-only`;
    if (!phone) return <img key={theme} loading="lazy" src={`${base}-${theme}.${ext}`} alt="" className={`${shown} ${className}`} />;
    return (
      <picture key={theme} className={`block ${shown}`}>
        <source media="(max-width: 639px)" srcSet={`${base}-phone-${theme}.${ext}`} />
        <img loading="lazy" src={`${base}-${theme}.${ext}`} alt="" className={className} />
      </picture>
    );
  };
  return <>{picture('light')}{picture('dark')}</>;
}
