export * from './lib/prisma.service';
export * from './lib/database.module';

// Generated Prisma types and enums, re-exported so server-side code has one
// import path for persistence types.
export * from './generated/enums';
export type { PrismaClient } from './generated/client';

// Type-level parity assertion between @los/shared enums and the database enums.
// Imported for its side effect on the type checker; it emits nothing.
import './lib/enum-parity';
