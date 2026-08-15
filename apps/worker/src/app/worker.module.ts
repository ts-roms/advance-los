import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@los/database';
import { CreditServicesModule } from '@los/credit';
import { validateEnvironment } from './environment';

/**
 * The worker's dependency graph.
 *
 * Deliberately narrow: it needs the database and the credit services its
 * activities call, and nothing else. No controllers, no guards, no HTTP — those
 * belong to the API and would only be dead weight in a process that never
 * serves a request.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment, cache: true }),
    DatabaseModule,
    CreditServicesModule,
  ],
})
export class WorkerModule {}
