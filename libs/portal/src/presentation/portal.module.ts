import { Module } from '@nestjs/common';
import { AuthModule } from '@los/auth';
import { LoansModule } from '@los/loans';
import { PortalService } from '../application/portal.service';
import { PortalController } from './portal.controller';

/**
 * The borrower portal.
 *
 * Its own library, at tier 4, because it composes across customers,
 * applications and servicing — and the boundary rules caught the first attempt
 * to put it inside `libs/customer`, which sits at tier 2 and may not depend on
 * servicing. The rule was right: a portal that reads loans is not part of the
 * customer context, it is a surface built on top of several.
 */
@Module({
  imports: [AuthModule, LoansModule],
  controllers: [PortalController],
  providers: [PortalService],
  exports: [PortalService],
})
export class PortalModule {}
