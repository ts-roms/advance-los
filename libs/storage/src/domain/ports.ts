/**
 * Object storage port.
 *
 * The loan domain never learns which provider is behind this. Today it is
 * MinIO in development and S3 in production; the interface would serve GCS or
 * Azure Blob unchanged, which is the point — a lending platform outlives its
 * infrastructure choices.
 */

export interface StoredObject {
  bucket: string;
  key: string;
  /** Provider version id, where the bucket has versioning enabled. */
  versionId: string | null;
  sizeBytes: number;
  contentHash: string;
}

export interface PutObjectInput {
  bucket: string;
  key: string;
  body: Buffer;
  contentType: string;
  /**
   * Metadata stored alongside the object.
   *
   * Deliberately limited to non-identifying values. Object metadata is not
   * encrypted at rest by default and appears in provider access logs, so a
   * customer name or ID number must never be put here.
   */
  metadata?: Record<string, string>;
}

export interface ObjectStorage {
  put(input: PutObjectInput): Promise<StoredObject>;
  get(bucket: string, key: string): Promise<Buffer>;
  exists(bucket: string, key: string): Promise<boolean>;

  /**
   * A short-lived URL for reading an object directly.
   *
   * Used so a 40 MB scanned title deed streams from storage to the browser
   * rather than through the API. The TTL is deliberately minutes, not hours: the
   * URL grants unauthenticated access to a customer's document to anyone holding
   * it, and it will end up in browser history and referrer headers.
   */
  presignedDownloadUrl(bucket: string, key: string, ttlSeconds: number): Promise<string>;

  /** Objects are not deleted in normal operation; see the document retention rules. */
  remove(bucket: string, key: string): Promise<void>;
}

export const OBJECT_STORAGE = Symbol('ObjectStorage');
