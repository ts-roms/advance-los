import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { CurrentUser, RequirePermissions } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { ApiErrorCode } from '@los/shared';
import { DocumentService } from '../application/document.service';

/**
 * The subset of multer's uploaded-file shape this controller uses.
 *
 * Declared locally rather than relying on the `Express.Multer` global, which
 * only exists once `@types/multer` has been pulled into the compilation — a
 * fragile dependency on type-acquisition order that breaks the build depending
 * on which project is compiled first.
 */
interface UploadedFilePart {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@ApiTags('Documents')
@Controller({ path: 'applications/:applicationId/documents', version: '1' })
export class DocumentsController {
  constructor(
    private readonly documents: DocumentService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.DOCUMENT_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      // Buffered in memory so the bytes can be validated before anything
      // touches disk or object storage. The limit is enforced here as well as
      // in the domain: multer aborts an oversized stream without buffering all
      // of it, which a check running on a complete buffer cannot do.
      limits: { fileSize: 26_214_400, files: 1 },
    }),
  )
  @ApiOperation({
    summary: 'Upload a document against an application.',
    description:
      'The declared content type and filename are accepted but never trusted: the stored type is ' +
      'sniffed from the file signature, and the storage key is derived from server-side ' +
      'identifiers only. Re-uploading a document type supersedes the previous file rather than ' +
      'overwriting it.',
  })
  async upload(
    @Param('applicationId') applicationId: string,
    @Query('documentType') documentType: string,
    @Query('replacesDocumentId') replacesDocumentId: string | undefined,
    @UploadedFile() file: UploadedFilePart | undefined,
    @CurrentUser() staff: AuthSubject,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Attach a file under the "file" field.',
      });
    }

    if (!documentType) {
      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Specify the documentType query parameter.',
      });
    }

    return this.documents.upload({
      applicationId,
      documentType,
      fileName: file.originalname,
      declaredContentType: file.mimetype,
      bytes: file.buffer,
      uploadedByStaffId: staff.staffId,
      replacesDocumentId: replacesDocumentId ?? null,
    });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.DOCUMENT_READ)
  @ApiOperation({ summary: 'List the documents held against an application.' })
  async list(@Param('applicationId') applicationId: string) {
    return { items: await this.documents.listForApplication(applicationId) };
  }

  @Get(':documentId/download-url')
  @RequirePermissions(PERMISSIONS.DOCUMENT_DOWNLOAD)
  @ApiOperation({
    summary: 'Issue a short-lived URL for viewing a document.',
    description:
      'The URL grants unauthenticated read access to whoever holds it, so its lifetime is ' +
      'measured in minutes and it should not be logged or forwarded.',
  })
  async downloadUrl(@Param('documentId') documentId: string) {
    const ttl = Number(this.config.get('S3_PRESIGNED_URL_TTL_SECONDS') ?? 300);
    return this.documents.downloadUrl(documentId, ttl);
  }
}
