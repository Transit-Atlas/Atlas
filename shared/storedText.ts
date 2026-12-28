import { brotliDecompressSync, gunzipSync } from 'node:zlib';

/**
 * CIV-7760: a file in our buckets can be stored compressed, with the kind named in its Content-Encoding. A fetch unpacks it by
 * itself; a read of the bucket (the S3 client, a Worker's binding) gets the stored bytes, so every such reader goes through here.
 * Files of older releases are stored plain and carry no encoding: they come back as they are.
 */
export function unpackStored(bytes: Uint8Array, encoding: string | null | undefined): Uint8Array {
  if (!encoding || encoding === 'identity') return bytes;
  if (encoding === 'br') return brotliDecompressSync(bytes);
  if (encoding === 'gzip') return gunzipSync(bytes);
  throw new Error(`A stored file has a Content-Encoding this code cannot unpack: ${encoding}`);
}

/** The text of a file read from a bucket, stored plain or compressed. */
export const storedText = (bytes: Uint8Array, encoding: string | null | undefined): string => new TextDecoder().decode(unpackStored(bytes, encoding));

/** An answer of the S3 client's GetObject. */
export interface S3Stored { ContentEncoding?: string; Body?: { transformToString(): Promise<string>; transformToByteArray(): Promise<Uint8Array> } }
export const s3Text = async (res: S3Stored): Promise<string> =>
  res.ContentEncoding ? storedText(await res.Body!.transformToByteArray(), res.ContentEncoding) : res.Body!.transformToString();

/** An object from a Worker's bucket binding. */
export interface BoundStored { text(): Promise<string>; arrayBuffer?(): Promise<ArrayBuffer>; httpMetadata?: { contentEncoding?: string } }
export const boundText = async (obj: BoundStored): Promise<string> => {
  const encoding = obj.httpMetadata?.contentEncoding;
  return encoding ? storedText(new Uint8Array(await obj.arrayBuffer!()), encoding) : obj.text();
};

/** One file's bytes in an object that joins several (CIV-7705); with `br` they are compressed on their own. */
export interface StoredPart { offset: number; length: number; br?: true }
export function partText(bytes: Uint8Array, part: StoredPart): string {
  if (bytes.length !== part.length) throw new Error(`Asked for ${part.length} bytes of a joined file and got ${bytes.length}.`);
  return storedText(bytes, part.br ? 'br' : null);
}
