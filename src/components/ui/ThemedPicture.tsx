/**
 * A picture with a light and a dark version; CSS shows the current theme's (index.css, .theme-light-only), and
 * `lazy` keeps the hidden one from downloading (CIV-6129: a lazy picture that isn't drawn is never fetched). Decorative: the text beside it says what it shows. One component for About and the For Transit Planners page (CIV-1754).
 */
export default function ThemedPicture({ base, ext, className }: { base: string; ext: string; className: string }) {
  return (
    <>
      <img loading="lazy" src={`${base}-light.${ext}`} alt="" className={`theme-light-only ${className}`} />
      <img loading="lazy" src={`${base}-dark.${ext}`} alt="" className={`theme-dark-only ${className}`} />
    </>
  );
}
