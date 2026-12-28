/** The part of node:zlib the Workers use (shared/storedText.ts; nodejs_compat provides it). Their type check has no Node types. */
declare module 'node:zlib' {
  export function brotliDecompressSync(bytes: Uint8Array): Uint8Array;
  export function brotliCompressSync(text: string): Uint8Array;
  export function gunzipSync(bytes: Uint8Array): Uint8Array;
}
