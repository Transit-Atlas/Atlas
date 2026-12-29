import { useEffect, useState } from 'react';

/** How long the words must hold still before they are read out, so typing or a running count isn't answered at every change. */
const ANNOUNCE_AFTER_MS = 500;

/** A status line only screen readers get. It starts empty: a reader skips text that is already there when the line appears (CIV-7391). */
export default function Announcement({ text }: { text: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return <p role="status" className="sr-only">{said}</p>;
}
