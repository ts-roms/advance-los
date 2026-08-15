import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OBJECT_STORAGE } from '../domain/ports';
import { S3ObjectStorage } from '../infrastructure/s3-object-storage';

/**
 * Binds the object storage port to its S3-compatible implementation.
 *
 * Global because documents, contracts and reports all need it, and the port is
 * the same for each — only the bucket differs.
 */
@Global()
@Module({
  providers: [
    {
      provide: OBJECT_STORAGE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new S3ObjectStorage({
          endpoint: config.getOrThrow<string>('S3_ENDPOINT'),
          region: config.get<string>('S3_REGION') ?? 'us-east-1',
          accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY_ID'),
          secretAccessKey: config.getOrThrow<string>('S3_SECRET_ACCESS_KEY'),
          forcePathStyle: config.get('S3_FORCE_PATH_STYLE') !== false,
          serverSideEncryption: config.get('S3_SERVER_SIDE_ENCRYPTION') === true,
        }),
    },
  ],
  exports: [OBJECT_STORAGE],
})
export class StorageModule {}
