import { useCallback, useState } from 'react';

/**
 * CIV-5532: a form's save state (idle, busy while it saves, failed when the save said no), the one copy the MCP link card's
 * forms and the Generate page share. `run` marks it busy, awaits the save and returns its result.
 */
export function useSaveState() {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const run = useCallback(async <R extends { ok: boolean }>(save: () => Promise<R>): Promise<R> => {
    setState('busy');
    const r = await save();
    setState(r.ok ? 'idle' : 'failed');
    return r;
  }, []);
  return { busy: state === 'busy', failed: state === 'failed', run };
}
