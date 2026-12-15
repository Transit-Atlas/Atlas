/**
 * CIV-5878: a stand-in for the Workers runtime's 'cloudflare:workers' module in Node tests (vitest.config.ts aliases it).
 * WorkerEntrypoint keeps the env it is given, as the runtime's does.
 */
export class WorkerEntrypoint<E = unknown> {
  constructor(readonly ctx: unknown, readonly env: E) {}
}
