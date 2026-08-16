import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/*
 * Lives in `infrastructure/` rather than `lib/` on purpose.
 *
 * `AuditService` is `@Injectable` and takes `PrismaService` by constructor
 * injection, and the workspace lint rules switch `consistent-type-imports` off
 * exactly where decorators live — the hexagon folders. In `lib/` the rule
 * applies, and following its advice would rewrite the Prisma import to
 * `import type`, erase the class at runtime, and leave Nest unable to resolve
 * the dependency at boot.
 */

/**
 * Provides the audit trail to the whole application.
 *
 * Global for the same reason `DatabaseModule` is: auditing is cross-cutting, and
 * a context that has to remember to import a module before it can record what it
 * did is a context that will eventually forget. Making it always available
 * removes the only excuse for not writing an entry.
 */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
