export type AtlasMode = 'public' | 'preview' | 'beta' | 'dev';

/** The env values that pick the Atlas mode: Vite's import.meta.env in the app, process.env in a Vercel function. */
export interface AtlasModeEnv {
  VITE_ATLAS_MODE?: unknown;
  DEV?: unknown;
  VITE_PREVIEW_BUILD?: unknown;
  VITE_BETA_BUILD?: unknown;
}

/**
 * The one resolver for the four modes. An explicit VITE_ATLAS_MODE wins; else Vite's own DEV (the boolean true, so a
 * process.env string never counts), then VITE_PREVIEW_BUILD, then VITE_BETA_BUILD, else public.
 */
export function resolveAtlasMode(env: AtlasModeEnv | undefined): AtlasMode {
  const configured = env?.VITE_ATLAS_MODE;
  if (configured === 'public' || configured === 'preview' || configured === 'beta' || configured === 'dev') return configured;
  if (env?.DEV === true) return 'dev';
  if (env?.VITE_PREVIEW_BUILD === 'true') return 'preview';
  return env?.VITE_BETA_BUILD === 'true' ? 'beta' : 'public';
}
