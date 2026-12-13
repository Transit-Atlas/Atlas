/**
 * CIV-5350: the two ways the Workers read one key of an R2 bucket, once: the recorder's pack run and the Live reader's
 * snapshot store read its bytes; the Live files sources (atlas-mcp, atlas-live-read) read its text. A missing key is
 * null. Read only; the bucket types are the part of R2Bucket these use, so no Worker's own types are needed here.
 */

/** The key's bytes, or null when the bucket has none. */
export const bucketBytes = (bucket: { get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null> }) =>
  async (key: string): Promise<Uint8Array | null> => {
    const obj = await bucket.get(key);
    return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
  };

/** The key's text, or null when the bucket has none. */
export const bucketText = (bucket: { get(key: string): Promise<{ text(): Promise<string> } | null> }) =>
  async (key: string): Promise<string | null> => (await bucket.get(key))?.text() ?? null;
