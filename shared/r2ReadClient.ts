import { S3Client } from '@aws-sdk/client-s3';

/**
 * CIV-5024: the one read client for R2 (region auto, the account's r2.cloudflarestorage.com endpoint), used by the Live
 * archive fetch, the local API's Live bucket and the hosted MCP's Live readers. Each caller checks its own keys first.
 * Writes use pipeline/r2.ts getR2Client(), which carries the CI network fixes and the missing-write-key message.
 */
export function r2ReadClient(accountId: string, accessKeyId: string, secretAccessKey: string): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
}
