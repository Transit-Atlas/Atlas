import { Fragment, type ReactNode } from 'react';
import { useLocation } from 'react-router';

/** A page built anew for each address: without it, going from one agency to another keeps the first one's page (CIV-6157). */
export default function PagePerAddress({ children }: { children: ReactNode }) {
  return <Fragment key={useLocation().pathname}>{children}</Fragment>;
}
