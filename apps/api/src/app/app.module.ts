import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TerminusModule } from '@nestjs/terminus';
import { DatabaseModule } from '@los/database';
import { AuditModule } from '@los/audit';
import { AuthModule, CustomerSessionGuard, PermissionsGuard, SessionGuard } from '@los/auth';
import { AdministrationModule } from '@los/administration';
import { LoanProductsModule } from '@los/loan-products';
import { LoanApplicationsModule } from '@los/loan-applications';
import { CustomerModule } from '@los/customer';
import { StorageModule } from '@los/storage';
import { DocumentsModule } from '@los/documents';
import { CreditModule } from '@los/credit';
import { PaymentsModule } from '@los/payments';
import { LoansModule } from '@los/loans';
import { PortalModule } from '@los/portal';
import { WorkflowModule } from '@los/workflow';
import { validateEnvironment } from '../config/environment';
import { CorrelationIdMiddleware } from '../common/correlation-id.middleware';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // The same Zod schema that gates startup also normalises the values, so
      // `ConfigService.get('AUTH_SESSION_TTL_SECONDS')` returns a number rather
      // than the string the environment actually held.
      validate: validateEnvironment,
      cache: true,
    }),

    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 300 },
    ]),

    TerminusModule,
    DatabaseModule,
    // Global, like DatabaseModule: auditing is cross-cutting, and a context that
    // has to remember to import a module before it can record what it did is a
    // context that will eventually forget.
    AuditModule,
    AuthModule,
    StorageModule,
    CustomerModule,
    DocumentsModule,
    WorkflowModule,
    CreditModule,
    PaymentsModule,
    LoansModule,
    PortalModule,
    LoanProductsModule,
    LoanApplicationsModule,
    AdministrationModule,
  ],
  controllers: [HealthController],
  providers: [
    // Rate limiting first: an unauthenticated flood should be rejected before
    // it reaches session lookup, which costs a database round trip.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Identity before authorisation: SessionGuard answers "who are you?" and
    // never rejects; PermissionsGuard answers "may you?" and does.
    { provide: APP_GUARD, useClass: SessionGuard },
    // The borrower portal's own identity. Runs before PermissionsGuard and
    // rejects outright: a portal route has no meaning without a borrower, and
    // there is no permission check behind it to produce the 401 instead.
    { provide: APP_GUARD, useClass: CustomerSessionGuard },
    // Registered globally so authorisation is deny-by-default. A controller
    // added without decorators is protected; exposure requires an explicit
    // @Public(). The reverse arrangement means one forgotten decorator
    // publishes customer data.
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // '{*path}' is the path-to-regexp v8 spelling of a catch-all; the bare '*'
    // that older Nest examples use is auto-converted with a deprecation warning.
    consumer.apply(CorrelationIdMiddleware).forRoutes('{*path}');
  }
}
