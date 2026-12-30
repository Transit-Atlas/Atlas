/** The deployment's build id by Vercel's precedence: the git commit, else the deployment id; undefined when neither is set. Each caller adds its own fallback. */
export function buildIdFromEnv(env: { VERCEL_GIT_COMMIT_SHA?: string; VERCEL_DEPLOYMENT_ID?: string }): string | undefined {
  return env.VERCEL_GIT_COMMIT_SHA || env.VERCEL_DEPLOYMENT_ID || undefined;
}

/**
 * CIV-7950: what the site's /api/version lists in `reads` once its pages read a file named on its own; a release names one only then (agencyReuse.ts). Here because this file
 * imports nothing: the Vercel copy of the function can't load a file whose own imports have no .js ending.
 */
export const SITE_READS_NAMED_FILES = 'agency-files-by-name';
