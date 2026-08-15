import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 moved configuration out of package.json into this file, and moved
 * connection URLs out of schema.prisma into here.
 *
 * The schema is a folder rather than a single file: a lending data model runs to
 * hundreds of models, and one 4,000-line schema.prisma is unreviewable. Each
 * file corresponds to a bounded context, so a change to the product engine shows
 * up as a diff to product.prisma and nothing else.
 *
 * Note the two URLs. `directUrl` is an unpooled connection used by
 * `prisma migrate`: DDL cannot run through a transaction-mode connection pooler,
 * which multiplexes statements across backends and will happily split a
 * migration's DDL from the transaction that was supposed to contain it.
 */
export default defineConfig({
  schema: 'prisma/schema',

  datasource: {
    url: process.env.DATABASE_URL ?? '',
    directUrl: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? '',
  },

  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
});
