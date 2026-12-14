/** The deployment's build id by Vercel's precedence: the git commit, else the deployment id; undefined when neither is set. Each caller adds its own fallback. */
export function buildIdFromEnv(env: { VERCEL_GIT_COMMIT_SHA?: string; VERCEL_DEPLOYMENT_ID?: string }): string | undefined {
  return env.VERCEL_GIT_COMMIT_SHA || env.VERCEL_DEPLOYMENT_ID || undefined;
}
