import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './environment';

/**
 * The environment schema is the last line of defence against a deployment that
 * looks healthy and behaves wrongly. These pin the rules that matter most.
 */

const MINIMAL = {
  DATABASE_URL: 'postgresql://los:pw@localhost:5432/los',
  REDIS_URL: 'redis://localhost:6379',
  AUTH_SESSION_SECRET: 'a'.repeat(48),
  ENCRYPTION_KEY_V1: 'b'.repeat(32),
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET_DOCUMENTS: 'los-documents',
};

describe('validateEnvironment', () => {
  it('accepts a minimal development configuration', () => {
    const env = validateEnvironment({ ...MINIMAL });
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(3333);
  });

  it('coerces numeric and boolean strings, since env values are always strings', () => {
    const env = validateEnvironment({ ...MINIMAL, API_PORT: '4000', AUTH_COOKIE_SECURE: 'true' });
    expect(env.API_PORT).toBe(4000);
    expect(env.AUTH_COOKIE_SECURE).toBe(true);
  });

  it('splits the CORS origin list', () => {
    const env = validateEnvironment({
      ...MINIMAL,
      CORS_ALLOWED_ORIGINS: 'http://a.test, http://b.test',
    });
    expect(env.CORS_ALLOWED_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('reports every problem at once', () => {
    // Fixing one variable, redeploying, and finding the next is a slow way to
    // spend an outage.
    try {
      validateEnvironment({});
      expect.unreachable('should have thrown');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('DATABASE_URL');
      expect(message).toContain('REDIS_URL');
      expect(message).toContain('AUTH_SESSION_SECRET');
    }
  });

  it('rejects a database URL that is not PostgreSQL', () => {
    expect(() => validateEnvironment({ ...MINIMAL, DATABASE_URL: 'mysql://host/db' })).toThrow();
  });

  it('rejects a session secret too short to be entropy', () => {
    expect(() => validateEnvironment({ ...MINIMAL, AUTH_SESSION_SECRET: 'changeme' })).toThrow();
  });
});

describe('production hardening', () => {
  const PRODUCTION = {
    ...MINIMAL,
    NODE_ENV: 'production',
    AUTH_COOKIE_SECURE: 'true',
    CORS_ALLOWED_ORIGINS: 'https://staff.example.com',
  };

  it('accepts a hardened production configuration', () => {
    expect(() => validateEnvironment({ ...PRODUCTION })).not.toThrow();
  });

  it('refuses a placeholder session secret', () => {
    expect(() =>
      validateEnvironment({
        ...PRODUCTION,
        AUTH_SESSION_SECRET: 'replace-me-with-48-bytes-of-base64-entropy',
      }),
    ).toThrow(/placeholder session secret/);
  });

  it('refuses a placeholder encryption key', () => {
    expect(() =>
      validateEnvironment({
        ...PRODUCTION,
        ENCRYPTION_KEY_V1: 'replace-me-with-32-bytes-of-base64-entropy',
      }),
    ).toThrow(/placeholder encryption key/);
  });

  it('refuses an insecure session cookie', () => {
    expect(() => validateEnvironment({ ...PRODUCTION, AUTH_COOKIE_SECURE: 'false' })).toThrow(
      /Secure in production/,
    );
  });

  it('refuses a plaintext HTTP origin', () => {
    expect(() =>
      validateEnvironment({ ...PRODUCTION, CORS_ALLOWED_ORIGINS: 'http://staff.example.com' }),
    ).toThrow(/Plaintext HTTP origins/);
  });

  it('applies none of those rules in development', () => {
    // Enforcing them everywhere would make local development needlessly
    // painful; not enforcing them at all is how a placeholder secret ships.
    expect(() =>
      validateEnvironment({
        ...MINIMAL,
        AUTH_SESSION_SECRET: 'replace-me-with-48-bytes-of-base64-entropy',
      }),
    ).not.toThrow();
  });
});
