/**
 * Persistence port for the documents context.
 *
 * Exists because the lint rules — correctly — refused to let the application
 * layer import Prisma. The service orchestrates validate → store → record; how
 * a document row is written is this port's problem.
 */

export interface DocumentRecord {
  id: string;
  documentType: string;
  status: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  currentVersionNumber: number;
  storageBucket: string;
  storageKey: string;
  createdAt: Date;
}

export interface RecordVersionInput {
  applicationId: string;
  /** Null creates a new document; a value supersedes an existing one. */
  existingDocumentId: string | null;
  documentId: string;
  documentType: string;
  version: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  contentHash: string;
  storageBucket: string;
  storageKey: string;
  storageVersionId: string | null;
  documentDate: Date | null;
  uploadedByStaffId: string | null;
  uploadedByCustomerId: string | null;
}

export interface DocumentRepository {
  applicationExists(applicationId: string): Promise<boolean>;

  /** The current, non-superseded document of a type, if one exists. */
  findCurrent(applicationId: string, documentType: string): Promise<DocumentRecord | null>;

  /**
   * Writes the document and its version row atomically. A version-less
   * document is not a state any reader should have to handle.
   */
  recordVersion(input: RecordVersionInput): Promise<DocumentRecord>;

  listForApplication(applicationId: string): Promise<DocumentRecord[]>;

  findById(documentId: string): Promise<DocumentRecord | null>;
}

export const DOCUMENT_REPOSITORY = Symbol('DocumentRepository');
