import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CLOCK,
  PASSWORD_HASHER,
  SESSION_REPOSITORY,
  STAFF_DIRECTORY,
  TOKEN_GENERATOR,
  StaffAuthenticationService,
} from '../application/staff-authentication.service';
import { CustomerAuthenticationService } from '../application/customer-authentication.service';
import { SystemClock } from '../domain/ports';
import { Argon2PasswordHasher, CryptoTokenGenerator } from '../infrastructure/crypto-adapters';
import {
  PrismaStaffDirectory,
  PrismaStaffSessionRepository,
} from '../infrastructure/prisma-auth.repositories';
import { AuthController } from './auth.controller';
import { SessionGuard } from './session.guard';
import { CustomerSessionGuard } from './customer-session.guard';

/**
 * Composition root for authentication.
 *
 * Global because `SessionGuard` is registered application-wide and therefore
 * needs `StaffAuthenticationService` available everywhere.
 *
 * Argon2 parameters come from configuration rather than the code default: the
 * development values are tuned to keep a test suite fast, and production needs
 * considerably higher cost. Binding them here means the difference is a
 * deployment setting, not a code change.
 */
@Global()
@Module({
  controllers: [AuthController],
  providers: [
    StaffAuthenticationService,
    CustomerAuthenticationService,
    SessionGuard,
    CustomerSessionGuard,
    {
      provide: PASSWORD_HASHER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Argon2PasswordHasher({
          memoryKiB: Number(config.get('AUTH_ARGON2_MEMORY_KIB') ?? 19_456),
          timeCost: Number(config.get('AUTH_ARGON2_TIME_COST') ?? 2),
          parallelism: Number(config.get('AUTH_ARGON2_PARALLELISM') ?? 1),
        }),
    },
    { provide: TOKEN_GENERATOR, useClass: CryptoTokenGenerator },
    { provide: STAFF_DIRECTORY, useClass: PrismaStaffDirectory },
    { provide: SESSION_REPOSITORY, useClass: PrismaStaffSessionRepository },
    { provide: CLOCK, useValue: SystemClock },
  ],
  exports: [
    StaffAuthenticationService,
    CustomerAuthenticationService,
    SessionGuard,
    CustomerSessionGuard,
  ],
})
export class AuthModule {}
