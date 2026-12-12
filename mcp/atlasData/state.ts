import type { AtlasStore, IndexedAgency, McpFeature, RouteSummary } from '../../shared/mcpStore';

type Feature = McpFeature;

/** Where the tools read from (CIV-1840): the store a caller sets (disk for the local server, R2 for the hosted one, memory in tests). This module is pure: no files, no network, so a Worker can import it. */
let current: AtlasStore | null = null;
export const store: AtlasStore = new Proxy({} as AtlasStore, { get: (_t, k) => { if (!current) throw new Error('No store set: call useStore() first.'); return (current as unknown as Record<string | symbol, unknown>)[k]; } });
export function useStore(s: AtlasStore): void { current = s; loaded.clear(); summaries.clear(); daySummaries.clear(); index = null; }
export const currentStore = () => store;
/** Frees one agency's loaded route lines (the index build holds one agency at a time). */
export function forget(slug: string): void { loaded.delete(slug); for (const k of [...daySummaries.keys()]) if (k.startsWith(`${slug}|`)) daySummaries.delete(k); store.evict?.(slug); }

export const loaded = new Map<string, Feature[]>();
export const summaries = new Map<string, Promise<RouteSummary[] | null>>();
export const daySummaries = new Map<string, RouteSummary[]>();

/** The agency index, built once per store (agencyIndex in ranking.ts). */
export let index: IndexedAgency[] | null = null;
export function setIndex(v: IndexedAgency[] | null): void { index = v; }
