import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentService } from '../application/document.service';
import { DOCUMENT_REPOSITORY } from '../domain/ports';
import { PrismaDocumentRepository } from '../infrastructure/prisma-document.repository';
import { DocumentsController } from './documents.controller';

@Module({
  controllers: [DocumentsController],
  providers: [
    DocumentService,
    { provide: DOCUMENT_REPOSITORY, useClass: PrismaDocumentRepository },
    {
      provide: 'DOCUMENT_BUCKET',
      inject: [ConfigService],
      useFactory: (config: ConfigService) => config.getOrThrow<string>('S3_BUCKET_DOCUMENTS'),
    },
    {
      provide: 'UPLOAD_MAX_BYTES',
      inject: [ConfigService],
      useFactory: (config: ConfigService) => Number(config.get('UPLOAD_MAX_BYTES') ?? 26_214_400),
    },
  ],
  exports: [DocumentService],
})
export class DocumentsModule {}
