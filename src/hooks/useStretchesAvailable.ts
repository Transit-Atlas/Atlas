import { useEffect, useState } from 'react';
import type { Agency } from '../App';
import { fetchAgencyStretches } from '../lib/agencyGeo';

/**
 * CIV-1092: whether "Combine shared stretches" can do anything: at least one agency in view has a published stretches file
 * with lines in it. A missing file or the empty collection counts as none. Each agency is asked once per session
 * (fetchAgencyStretches keeps the answer), never per pan: only an agency newly in view is looked up.
 */
export function useStretchesAvailable(agencies: readonly Agency[], inViewKey: string, enabled: boolean): boolean {
  const [has, setHas] = useState<ReadonlySet<string>>(new Set());
  const [asked] = useState(() => new Set<string>());

  useEffect(() => {
    if (!enabled || !inViewKey) return;
    let live = true;
    for (const agency of agencies) {
      if (asked.has(agency.slug) || !inViewKey.split('|').includes(agency.slug)) continue;
      asked.add(agency.slug);
      void fetchAgencyStretches(agency).then(features => {
        if (live && features.length > 0) setHas(prev => new Set(prev).add(agency.slug));
      });
    }
    return () => { live = false; };
  }, [enabled, agencies, inViewKey, asked]);

  return enabled && inViewKey.split('|').some(slug => has.has(slug));
}
