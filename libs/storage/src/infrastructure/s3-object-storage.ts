import { createHash } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import type { ObjectStorage, PutObjectInput, StoredObject } from '../domain/ports';

export interface S3StorageOptions {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /**
   * MinIO addresses buckets by path (`/bucket/key`) rather than by virtual host
   * (`bucket.host/key`), which is what AWS uses. Getting this wrong produces a
   * DNS failure that looks nothing like a configuration problem.
   */
  forcePathStyle: boolean;
  /**
   * Whether to request SSE-S3 (`AES256`) per object.
   *
   * True against AWS, where the header is honoured unconditionally. False for a
   * developer MinIO with no KMS, which rejects the header outright
   * ("NotImplemented: KMS is not configured") — an error that reads like a code
   * bug rather than a deployment difference. MinIO deployments encrypt at rest
   * via bucket or volume configuration instead, so turning the header off does
   * not mean giving up encryption; it means the deployment owns it.
   */
  serverSideEncryption: boolean;
}

@Injectable()
export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;

  constructor(private readonly options: S3StorageOptions) {
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
      forcePathStyle: options.forcePathStyle,
    });
  }

  async put(input: PutObjectInput): Promise<StoredObject> {
    const contentHash = createHash('sha256').update(input.body).digest('hex');

    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: input.bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        // See serverSideEncryption on the options: per-object SSE for AWS,
        // deployment-level encryption for MinIO. Neither replaces
        // application-layer encryption of the identifiers inside a document.
        ...(this.options.serverSideEncryption && { ServerSideEncryption: 'AES256' as const }),
        // Sent so the provider verifies the body arrived intact rather than
        // trusting a truncated upload.
        ChecksumSHA256: createHash('sha256').update(input.body).digest('base64'),
        Metadata: input.metadata,
      }),
    );

    return {
      bucket: input.bucket,
      key: input.key,
      versionId: result.VersionId ?? null,
      sizeBytes: input.body.byteLength,
      contentHash,
    };
  }

  async get(bucket: string, key: string): Promise<Buffer> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) {
      throw new Error(`Object ${bucket}/${key} returned no body.`);
    }
    return Buffer.from(bytes);
  }

  async exists(bucket: string, key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return true;
    } catch {
      // Head returns 404 for a missing object and 403 when the caller may not
      // see it. Both mean "not available to us", and distinguishing them here
      // would leak the existence of objects the caller cannot read.
      return false;
    }
  }

  async presignedDownloadUrl(bucket: string, key: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: ttlSeconds },
    );
  }

  async remove(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }
}

/**
 * In-memory storage for tests and local development without MinIO.
 *
 * A real implementation of the port, not a stub that pretends: it stores bytes,
 * returns them, hashes them, and reports sizes. What it does not do is survive a
 * restart, which is exactly what makes it unsuitable for anything but a test.
 */
@Injectable()
export class InMemoryObjectStorage implements ObjectStorage {
  private readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  private static id(bucket: string, key: string): string {
    return `${bucket}/${key}`;
  }

  async put(input: PutObjectInput): Promise<StoredObject> {
    this.objects.set(InMemoryObjectStorage.id(input.bucket, input.key), {
      body: input.body,
      contentType: input.contentType,
    });

    return {
      bucket: input.bucket,
      key: input.key,
      versionId: null,
      sizeBytes: input.body.byteLength,
      contentHash: createHash('sha256').update(input.body).digest('hex'),
    };
  }

  async get(bucket: string, key: string): Promise<Buffer> {
    const object = this.objects.get(InMemoryObjectStorage.id(bucket, key));
    if (!object) throw new Error(`Object ${bucket}/${key} not found.`);
    return object.body;
  }

  async exists(bucket: string, key: string): Promise<boolean> {
    return this.objects.has(InMemoryObjectStorage.id(bucket, key));
  }

  async presignedDownloadUrl(bucket: string, key: string): Promise<string> {
    return `memory://${bucket}/${key}`;
  }

  async remove(bucket: string, key: string): Promise<void> {
    this.objects.delete(InMemoryObjectStorage.id(bucket, key));
  }
}
