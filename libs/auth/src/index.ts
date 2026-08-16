// Domain — ports and pure policy
export * from './domain/ports';
export * from './domain/credential-policy';

// Application — use cases
export * from './application/staff-authentication.service';
export * from './application/customer-authentication.service';

// Infrastructure — adapters
export * from './infrastructure/crypto-adapters';
export * from './infrastructure/prisma-auth.repositories';

// Presentation — guards, decorators, HTTP
export * from './presentation/decorators';
export * from './presentation/permissions.guard';
export * from './presentation/session.guard';
export * from './presentation/customer-session.guard';
export * from './presentation/auth.controller';
export * from './presentation/auth.module';
