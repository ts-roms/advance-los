import { z } from 'zod';

/**
 * Environment validation, shared by every server-side deployable.
 *
 * Lives here rather than in the API because the Temporal worker must validate
 * the *same* schema: a worker that starts against configuration the API would
 * have rejected is a worker quietly assessing against the wrong database. It
 * previously reached across projects by relative path, which the boundary rules
 * refused — correctly, since a shared contract belongs in a shared library.
 *
 * Each deployable validates its whole configuration at boot and refuses to start
 * on anything missing or malformed. A misconfigured deployment then fails loudly
 * in thirty seconds rather than silently at the first customer request — which
 * is the difference between a failed rollout and a partial outage nobody
 * notices until a disbursement goes to the wrong place.
 */

const nonEmpty = z.string().min(1);

/** Coerces a "true"/"false" string, since environment values are always strings. */
const booleanFromString = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

const port = z.coerce.number().int().min(1).max(65_535);
const positiveInt = z.coerce.number().int().positive();

export const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    API_PORT: port.default(3333),
    API_BASE_URL: z.url().default('http://localhost:3333'),

    // Comma-separated exact origins. Never "*" — these applications carry
    // session cookies and authenticated customer financial data.
    CORS_ALLOWED_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),

    DATABASE_URL: nonEmpty.startsWith('postgres'),
    DIRECT_DATABASE_URL: nonEmpty.startsWith('postgres').optional(),

    REDIS_URL: nonEmpty.startsWith('redis'),
    REDIS_KEY_PREFIX: z.string().default('los:'),

    // 48 bytes of base64 is 64 characters. Enforcing a floor here stops a
    // placeholder such as "changeme" from reaching production, where it would
    // make every session cookie forgeable.
    AUTH_SESSION_SECRET: z.string().min(32),
    AUTH_ACCESS_TOKEN_TTL_SECONDS: positiveInt.default(900),
    AUTH_SESSION_TTL_SECONDS: positiveInt.default(43_200),
    AUTH_COOKIE_DOMAIN: z.string().default('localhost'),
    AUTH_COOKIE_SECURE: booleanFromString.default(false),

    AUTH_ARGON2_MEMORY_KIB: positiveInt.default(19_456),
    AUTH_ARGON2_TIME_COST: positiveInt.default(2),
    AUTH_ARGON2_PARALLELISM: positiveInt.default(1),

    AUTH_MAX_FAILED_ATTEMPTS: positiveInt.default(5),
    AUTH_LOCKOUT_MINUTES: positiveInt.default(15),

    ENCRYPTION_KEY_V1: z.string().min(32),
    ENCRYPTION_ACTIVE_KEY_VERSION: positiveInt.default(1),

    OTP_LENGTH: z.coerce.number().int().min(4).max(10).default(6),
    OTP_TTL_SECONDS: positiveInt.default(300),
    OTP_MAX_ATTEMPTS: positiveInt.default(5),
    OTP_RESEND_COOLDOWN_SECONDS: positiveInt.default(60),

    S3_ENDPOINT: z.url(),
    S3_REGION: z.string().default('us-east-1'),
    S3_ACCESS_KEY_ID: nonEmpty,
    S3_SECRET_ACCESS_KEY: nonEmpty,
    S3_FORCE_PATH_STYLE: booleanFromString.default(true),
    S3_SERVER_SIDE_ENCRYPTION: booleanFromString.default(false),
    S3_BUCKET_DOCUMENTS: nonEmpty,
    S3_PRESIGNED_URL_TTL_SECONDS: positiveInt.default(300),
    UPLOAD_MAX_BYTES: positiveInt.default(26_214_400),

    RATE_LIMIT_GLOBAL_PER_MINUTE: positiveInt.default(300),
    RATE_LIMIT_AUTH_PER_MINUTE: positiveInt.default(10),
    RATE_LIMIT_OTP_PER_HOUR: positiveInt.default(5),

    KAFKA_ENABLED: booleanFromString.default(false),
    OPENSEARCH_ENABLED: booleanFromString.default(false),
    /** Gates the separate model-serving service, which does not exist yet. */
    ML_SERVICE_ENABLED: booleanFromString.default(false),

    /**
     * Which credit scorer to bind. `none` is a supported production
     * configuration, not a degraded one: ADR-0006 requires that origination runs
     * on deterministic policy alone when no model is available.
     *
     * Defaults to the in-process scorecard, which has no external dependency and
     * therefore nothing to be unavailable.
     */
    SCORING_DEFAULT_PROVIDER: z.enum(['scorecard', 'none']).default('scorecard'),
    /**
     * How long a scorer gets before the assessment proceeds without it.
     *
     * Deliberately short. A recommendation is advisory, so waiting on one is
     * never worth making a customer wait — and the timeout is what turns "the
     * model is slow" into "the file was decided on policy" rather than into a
     * request that hangs.
     */
    SCORING_TIMEOUT_MS: positiveInt.default(2_000),

    DEFAULT_CURRENCY: z.string().length(3).default('PHP'),
    DEFAULT_LOCALE: z.string().default('en-PH'),
    DEFAULT_TIMEZONE: z.string().default('Asia/Manila'),
  })
  // Cross-field rules that only matter in production. Enforcing them
  // unconditionally would make local development needlessly painful; not
  // enforcing them at all is how a placeholder secret ships.
  .superRefine((config, ctx) => {
    if (config.NODE_ENV !== 'production') return;

    if (config.AUTH_SESSION_SECRET.includes('replace-me')) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_SESSION_SECRET'],
        message: 'The placeholder session secret must not be used in production.',
      });
    }
    if (config.ENCRYPTION_KEY_V1.includes('replace-me')) {
      ctx.addIssue({
        code: 'custom',
        path: ['ENCRYPTION_KEY_V1'],
        message: 'The placeholder encryption key must not be used in production.',
      });
    }
    if (!config.AUTH_COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'Session cookies must be marked Secure in production.',
      });
    }
    if (config.CORS_ALLOWED_ORIGINS.some((origin) => origin.startsWith('http://'))) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'Plaintext HTTP origins are not permitted in production.',
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

/**
 * Validates `process.env`, reporting every problem at once.
 *
 * Reporting all failures together matters operationally: fixing one missing
 * variable, redeploying, and discovering the next one is a slow way to spend an
 * outage.
 */
export function validateEnvironment(raw: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(raw);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\n`);
  }

  return result.data;
}
