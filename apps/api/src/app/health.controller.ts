import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, PrismaHealthIndicator } from '@nestjs/terminus';
import { PrismaService } from '@los/database';
import { Public } from '@los/auth';

/**
 * Liveness and readiness.
 *
 * The two are separated because they answer different questions and a
 * deployment platform acts on them differently:
 *
 * - **Liveness** asks "is this process wedged?" It must not touch the database.
 *   If it did, a brief database outage would make every replica fail liveness,
 *   the orchestrator would restart all of them at once, and a recoverable
 *   incident would become a total one.
 *
 * - **Readiness** asks "can this replica serve traffic?" It does check the
 *   database, so a replica that has lost its connection is quietly removed from
 *   the load balancer instead of returning errors to customers.
 */
@ApiTags('Health')
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
  ) {}

  @Get('live')
  @Public()
  @ApiOperation({ summary: 'Liveness probe. Never touches a dependency.' })
  live(): { status: string } {
    return { status: 'ok' };
  }

  @Get('ready')
  @Public()
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness probe. Verifies the database is reachable.' })
  ready() {
    return this.health.check([
      () => this.prismaIndicator.pingCheck('database', this.prisma, { timeout: 2_000 }),
    ]);
  }
}
