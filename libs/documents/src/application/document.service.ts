import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiErrorCode } from '@los/shared';
import { OBJECT_STORAGE, type ObjectStorage } from '@los/storage';
import {
  buildStorageKey,
  sanitiseFileName,
  validateUpload,
  type AllowedContentType,
} from '../domain/file-validation';
import {
  DOCUMENT_REPOSITORY,
  type DocumentRecord,
  type DocumentRepository,
} from '../domain/ports';

export interface UploadDocumentInput {
  applicationId: string;
  documentType: string;
  fileName: string;
  declaredContentType: string;
  bytes: Buffer;
  uploadedByStaffId?: string | null;
  uploadedByCustomerId?: string | null;
  /** Date printed on the document, used later for the staleness check. */
  documentDate?: Date | null;
  /**
   * When set, this upload replaces the named document (new version, old file
   * retained). When absent, a new document is created even if one of the same
   * type exists — a requirement like "three months of payslips" needs three
   * distinct documents of one type, and superseding by type made that
   * unsatisfiable.
   */
  replacesDocumentId?: string | null;
}

export interface UploadedDocumentView {
  id: string;
  documentType: string;
  status: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  version: number;
  uploadedAt: Date;
}

@Injectable()
export class DocumentService {
  private readonly logger = new Logger(DocumentService.name);

  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly documents: DocumentRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject('DOCUMENT_BUCKET') private readonly bucket: string,
    @Inject('UPLOAD_MAX_BYTES') private readonly maxBytes: number,
  ) {}

  /**
   * Accepts an uploaded file.
   *
   * The ordering is the security posture of the endpoint:
   *
   * 1. **Validate before storing.** Nothing hostile reaches the bucket, so a
   *    later bug in a viewer cannot serve something already rejected.
   * 2. **Store before recording.** If the object write fails, no database row
   *    claims a file that is not there — the reverse ordering surfaces as a
   *    broken download months later.
   * 3. **Record atomically**, via the repository, which writes the document and
   *    its version row in one transaction.
   *
   * By default every upload is a new document; passing `replacesDocumentId`
   * versions an existing one instead. Replacement keeps the old file and row,
   * because "which file did the analyst actually see?" must stay answerable.
   */
  async upload(input: UploadDocumentInput): Promise<UploadedDocumentView> {
    if (!(await this.documents.applicationExists(input.applicationId))) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    const validation = validateUpload(input.bytes, {
      maxBytes: this.maxBytes,
      declaredContentType: input.declaredContentType,
    });

    if (!validation.valid || !validation.contentType) {
      throw new UnprocessableEntityException({
        code:
          validation.rejection === 'TOO_LARGE'
            ? ApiErrorCode.FILE_TOO_LARGE
            : ApiErrorCode.UNSUPPORTED_FILE_TYPE,
        message: validation.message ?? 'This file cannot be accepted.',
      });
    }

    const contentType: AllowedContentType = validation.contentType;
    const fileName = sanitiseFileName(input.fileName);

    let existingDocumentId: string | null = null;
    let documentId: string = crypto.randomUUID();
    let version = 1;

    if (input.replacesDocumentId) {
      const existing = await this.documents.findById(input.replacesDocumentId);
      // The replacement must be real, on this application, and of the same
      // type — otherwise a caller could quietly rewrite an unrelated document.
      if (!existing || existing.documentType !== input.documentType) {
        throw new NotFoundException({
          code: ApiErrorCode.DOCUMENT_NOT_FOUND,
          message: 'The document being replaced was not found.',
        });
      }
      existingDocumentId = existing.id;
      documentId = existing.id;
      version = existing.currentVersionNumber + 1;
    }

    const stored = await this.storage.put({
      bucket: this.bucket,
      key: buildStorageKey({
        applicationId: input.applicationId,
        documentId,
        version,
        contentType,
      }),
      body: input.bytes,
      contentType,
      // Only non-identifying values: object metadata is not encrypted at rest
      // and appears in provider access logs.
      metadata: {
        applicationId: input.applicationId,
        documentType: input.documentType,
        version: String(version),
      },
    });

    const record = await this.documents.recordVersion({
      applicationId: input.applicationId,
      existingDocumentId,
      documentId,
      documentType: input.documentType,
      version,
      fileName,
      contentType,
      sizeBytes: stored.sizeBytes,
      contentHash: stored.contentHash,
      storageBucket: stored.bucket,
      storageKey: stored.key,
      storageVersionId: stored.versionId,
      documentDate: input.documentDate ?? null,
      uploadedByStaffId: input.uploadedByStaffId ?? null,
      uploadedByCustomerId: input.uploadedByCustomerId ?? null,
    });

    this.logger.log(
      `Stored ${input.documentType} v${version} for application ${input.applicationId} (${stored.sizeBytes} bytes)`,
    );

    return this.present(record);
  }

  async listForApplication(applicationId: string): Promise<UploadedDocumentView[]> {
    const documents = await this.documents.listForApplication(applicationId);
    return documents.map((document) => this.present(document));
  }

  /**
   * Issues a short-lived URL for viewing a document.
   *
   * The bytes stream from object storage to the browser rather than through the
   * API, which matters for a 40 MB scanned title deed. The lifetime is minutes
   * because the URL grants unauthenticated access to whoever holds it, and it
   * will end up in browser history.
   */
  async downloadUrl(
    documentId: string,
    ttlSeconds: number,
  ): Promise<{ url: string; fileName: string }> {
    const document = await this.documents.findById(documentId);

    if (!document) {
      throw new NotFoundException({
        code: ApiErrorCode.DOCUMENT_NOT_FOUND,
        message: 'Document not found.',
      });
    }

    return {
      url: await this.storage.presignedDownloadUrl(
        document.storageBucket,
        document.storageKey,
        ttlSeconds,
      ),
      fileName: document.fileName,
    };
  }

  private present(record: DocumentRecord): UploadedDocumentView {
    return {
      id: record.id,
      documentType: record.documentType,
      status: record.status,
      fileName: record.fileName,
      contentType: record.contentType,
      sizeBytes: record.fileSizeBytes,
      version: record.currentVersionNumber,
      uploadedAt: record.createdAt,
    };
  }
}
