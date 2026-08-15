import 'reflect-metadata';
// Loaded before anything else reads process.env.
//
// `ConfigModule.forRoot()` also loads .env, but it does so while the AppModule
// decorator is being evaluated — which is *after* this file's own
// `validateEnvironment(process.env)` call in some import orders. Relying on that
// ordering meant the early validation silently fell back to schema defaults, and
// the symptom was CORS rejecting the staff portal's origin with no clue as to
// why. Loading it explicitly here removes the ordering dependency.
import 'dotenv/config';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { AppModule } from './app/app.module';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { validateEnvironment } from './config/environment';

async function bootstrap(): Promise<void> {
  // Validated before Nest starts, so a misconfigured deployment fails here
  // rather than at the first customer request.
  const env = validateEnvironment(process.env);

  const app = await NestFactory.create(AppModule, {
    logger:
      env.NODE_ENV === 'production'
        ? ['error', 'warn', 'log']
        : ['error', 'warn', 'log', 'debug', 'verbose'],
  });

  app.setGlobalPrefix('api');
  // URI versioning: /api/v1/... . An additive change ships without a new
  // version; a breaking one gets /v2 while /v1 keeps serving the mobile app
  // builds already in customers' hands.
  //
  // `VersioningType.URI` by name, not by its numeric value — the enum member
  // happens to be 0, and a hand-written `1` silently selects HEADER versioning,
  // which then fails at request time inside the adapter rather than at startup.
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.use(
    helmet({
      // The API serves JSON only — no page ever renders from it — so the
      // strictest CSP is free of charge here.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(compression());
  app.use(cookieParser(env.AUTH_SESSION_SECRET));

  // Exact origins with credentials enabled. A wildcard is not merely lax here —
  // browsers refuse `Access-Control-Allow-Origin: *` together with credentials,
  // so any wildcard would have to come with credentials disabled, which breaks
  // session cookies.
  app.enableCors({
    origin: env.CORS_ALLOWED_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Correlation-Id'],
    exposedHeaders: ['X-Correlation-Id'],
    maxAge: 600,
  });

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      // An unexpected property is a client bug or an attempt to set a field the
      // API does not expose. Silently dropping it hides both.
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Terminates in-flight requests cleanly on SIGTERM, so a rolling deploy does
  // not cut off a disbursement mid-flight.
  app.enableShutdownHooks();

  if (env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Advance LOS API')
      .setDescription(
        'Loan origination and servicing API. All monetary amounts are decimal strings with an ' +
          'explicit currency; never parse them as JSON numbers.',
      )
      .setVersion('1.0')
      .addCookieAuth('los_session')
      .addApiKey({ type: 'apiKey', name: 'Idempotency-Key', in: 'header' }, 'idempotency')
      .build();

    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config), {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(env.API_PORT);

  const logger = new Logger('Bootstrap');
  logger.log(`Advance LOS API listening on ${env.API_BASE_URL}/api/v1`);
  if (env.NODE_ENV !== 'production') {
    logger.log(`OpenAPI documentation at ${env.API_BASE_URL}/api/docs`);
  }
}

bootstrap().catch((error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start the API:', error);
  process.exit(1);
});
