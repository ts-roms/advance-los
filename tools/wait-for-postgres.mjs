import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';

/**
 * Waits for PostgreSQL to accept connections.
 *
 * `docker compose up -d` returns as soon as the container is *started*, not when
 * the database is ready to serve. Running `prisma migrate deploy` immediately
 * after fails with a connection error that looks like a configuration problem
 * and is really a race — so `pnpm setup` waits here first.
 *
 * A TCP probe rather than a query: it needs no client library, and "the port is
 * accepting connections" is precisely the condition the next command requires.
 */
const url = new URL(
  process.env['DIRECT_DATABASE_URL'] ??
    process.env['DATABASE_URL'] ??
    'postgresql://los:los_dev_password@localhost:5432/los',
);

const host = url.hostname;
const port = Number(url.port || 5432);
const timeoutMs = Number(process.env['DB_WAIT_TIMEOUT_MS'] ?? 60_000);

const deadline = Date.now() + timeoutMs;

function probe() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(2_000);
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

process.stdout.write(`Waiting for PostgreSQL at ${host}:${port} `);

while (Date.now() < deadline) {
  if (await probe()) {
    // Accepting TCP is not quite the same as ready to authenticate; a short
    // settle avoids a "the database system is starting up" error on the very
    // next command.
    await delay(500);
    process.stdout.write(' ready\n');
    process.exit(0);
  }
  process.stdout.write('.');
  await delay(1_000);
}

process.stdout.write('\n');
console.error(
  `PostgreSQL did not become ready within ${timeoutMs / 1000}s. Is \`pnpm infra:up\` running?`,
);
process.exit(1);
