import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';

/**
 * Provides the database connection to the whole application.
 *
 * Global because nearly every bounded context's infrastructure layer needs it,
 * and threading an import through twenty modules communicates nothing. The
 * boundary that actually matters — domain and application code not reaching the
 * ORM — is enforced by lint rather than by module wiring.
 */
@Global()
@Module({
  providers: [
    {
      provide: PrismaService,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new PrismaService({
          connectionString: config.getOrThrow<string>('DATABASE_URL'),
          logQueries: config.get<string>('NODE_ENV') === 'development',
        }),
    },
  ],
  exports: [PrismaService],
})
export class DatabaseModule {}
