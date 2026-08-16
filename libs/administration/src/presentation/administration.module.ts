import { Module } from '@nestjs/common';
import { AdminChangeService } from '../application/admin-change.service';
import { DirectoryService } from '../application/directory.service';
import { AdminChangeController } from './admin-change.controller';
import { AuditController } from './audit.controller';
import { DirectoryController } from './directory.controller';

/**
 * Composition root for administration.
 *
 * Two services, split by whether they write. `DirectoryService` reads and cannot
 * change anything; `AdminChangeService` is the only path to a configuration
 * write and puts a second person in front of every one. `AuditService` comes
 * from the global `AuditModule` — it is a platform capability, not something
 * this context owns.
 */
@Module({
  controllers: [DirectoryController, AdminChangeController, AuditController],
  providers: [DirectoryService, AdminChangeService],
  exports: [DirectoryService, AdminChangeService],
})
export class AdministrationModule {}
