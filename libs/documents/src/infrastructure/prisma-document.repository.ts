import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';
import type {
  DocumentRecord,
  DocumentRepository,
  RecordVersionInput,
} from '../domain/ports';

@Injectable()
export class PrismaDocumentRepository implements DocumentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async applicationExists(applicationId: string): Promise<boolean> {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      select: { id: true },
    });
    return application !== null;
  }

  async findCurrent(applicationId: string, documentType: string): Promise<DocumentRecord | null> {
    const document = await this.prisma.document.findFirst({
      where: {
        applicationId,
        type: documentType as never,
        deletedAt: null,
        status: { notIn: ['REPLACED'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    return document ? this.toRecord(document) : null;
  }

  async recordVersion(input: RecordVersionInput): Promise<DocumentRecord> {
    const document = await this.prisma.transaction(async (tx) => {
      const record = input.existingDocumentId
        ? await tx.document.update({
            where: { id: input.existingDocumentId },
            data: {
              status: 'UPLOADED',
              currentVersionNumber: input.version,
              fileName: input.fileName,
              contentType: input.contentType,
              fileSizeBytes: input.sizeBytes,
              contentHash: input.contentHash,
              storageBucket: input.storageBucket,
              storageKey: input.storageKey,
              storageVersionId: input.storageVersionId,
              documentDate: input.documentDate,
              // A replacement clears the previous verdict: the reviewer judges
              // the new file, not the old one.
              rejectionReason: null,
              rejectionCode: null,
              reviewedAt: null,
              reviewedByStaffId: null,
            },
          })
        : await tx.document.create({
            data: {
              id: input.documentId,
              type: input.documentType as never,
              status: 'UPLOADED',
              applicationId: input.applicationId,
              currentVersionNumber: input.version,
              fileName: input.fileName,
              contentType: input.contentType,
              fileSizeBytes: input.sizeBytes,
              contentHash: input.contentHash,
              storageBucket: input.storageBucket,
              storageKey: input.storageKey,
              storageVersionId: input.storageVersionId,
              documentDate: input.documentDate,
              uploadedByStaffId: input.uploadedByStaffId,
              uploadedByCustomerId: input.uploadedByCustomerId,
            },
          });

      await tx.documentVersion.create({
        data: {
          documentId: record.id,
          versionNumber: input.version,
          fileName: input.fileName,
          contentType: input.contentType,
          fileSizeBytes: input.sizeBytes,
          contentHash: input.contentHash,
          storageBucket: input.storageBucket,
          storageKey: input.storageKey,
          storageVersionId: input.storageVersionId,
          status: 'UPLOADED',
          uploadedByStaffId: input.uploadedByStaffId,
          uploadedByCustomerId: input.uploadedByCustomerId,
          reason: input.version === 1 ? 'INITIAL' : 'REPLACEMENT_AFTER_REJECTION',
        },
      });

      return record;
    });

    return this.toRecord(document);
  }

  async listForApplication(applicationId: string): Promise<DocumentRecord[]> {
    const documents = await this.prisma.document.findMany({
      where: { applicationId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return documents.map((document) => this.toRecord(document));
  }

  async findById(documentId: string): Promise<DocumentRecord | null> {
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, deletedAt: null },
    });
    return document ? this.toRecord(document) : null;
  }

  private toRecord(document: unknown): DocumentRecord {
    const row = document as {
      id: string;
      type: string;
      status: string;
      fileName: string;
      contentType: string;
      fileSizeBytes: number;
      currentVersionNumber: number;
      storageBucket: string;
      storageKey: string;
      createdAt: Date;
    };

    return {
      id: row.id,
      documentType: row.type,
      status: row.status,
      fileName: row.fileName,
      contentType: row.contentType,
      fileSizeBytes: row.fileSizeBytes,
      currentVersionNumber: row.currentVersionNumber,
      storageBucket: row.storageBucket,
      storageKey: row.storageKey,
      createdAt: row.createdAt,
    };
  }
}
