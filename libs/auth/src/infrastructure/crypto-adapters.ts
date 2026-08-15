import { createHash, randomBytes, timingSafeEqual as nodeTimingSafeEqual } from 'node:crypto';
import { hash as argon2Hash, verify as argon2Verify, type Algorithm } from '@node-rs/argon2';
import { Injectable } from '@nestjs/common';
import type { PasswordHasher, TokenGenerator } from '../domain/ports';

export interface Argon2Parameters {
  memoryKiB: number;
  timeCost: number;
  parallelism: number;
}

/**
 * Development defaults. Production values come from configuration and are
 * considerably higher — see `.env.example`.
 *
 * 19 MiB / t=2 / p=1 is the OWASP minimum for argon2id. Memory cost is the
 * parameter that matters against GPU and ASIC attack: raising `timeCost` slows
 * an attacker linearly, while raising `memoryKiB` raises the cost of every
 * parallel guessing lane at once.
 */
export const DEFAULT_ARGON2_PARAMETERS: Argon2Parameters = {
  memoryKiB: 19_456,
  timeCost: 2,
  parallelism: 1,
};

/**
 * argon2id, by its identifier in the argon2 specification
 * (0 = argon2d, 1 = argon2i, 2 = argon2id).
 *
 * Spelled as a literal because `@node-rs/argon2` exports `Algorithm` as an
 * ambient `const enum`, and `isolatedModules` — which this workspace requires,
 * since every consumer is bundled rather than whole-program compiled — forbids
 * reading a member of one at runtime.
 */
const ARGON2ID = 2 as Algorithm;

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  constructor(private readonly parameters: Argon2Parameters = DEFAULT_ARGON2_PARAMETERS) {}

  async hash(plaintext: string): Promise<string> {
    // argon2id — the hybrid variant. argon2i alone is weaker against
    // time-memory trade-off attacks; argon2d alone is vulnerable to side
    // channels. id is the variant to use unless there is a specific reason.
    return argon2Hash(plaintext, {
      algorithm: ARGON2ID,
      memoryCost: this.parameters.memoryKiB,
      timeCost: this.parameters.timeCost,
      parallelism: this.parameters.parallelism,
    });
  }

  async verify(hash: string, plaintext: string): Promise<boolean> {
    try {
      return await argon2Verify(hash, plaintext);
    } catch {
      // A malformed or truncated hash is a verification failure, not a crash.
      // Propagating would turn a corrupt row into a 500 that distinguishes it
      // from an ordinary wrong password — an information leak.
      return false;
    }
  }

  needsRehash(hash: string): boolean {
    // Encoded form: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<digest>
    const parameters = /\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(hash);
    if (!parameters) return true;

    const [, memory, time, parallelism] = parameters;
    return (
      Number(memory) < this.parameters.memoryKiB ||
      Number(time) < this.parameters.timeCost ||
      Number(parallelism) < this.parameters.parallelism
    );
  }
}

@Injectable()
export class CryptoTokenGenerator implements TokenGenerator {
  /**
   * 32 bytes of CSPRNG output, base64url encoded.
   *
   * `randomBytes`, never `Math.random()`: session tokens and OTP codes are
   * security material, and a predictable PRNG makes them guessable.
   */
  generate(byteLength = 32): string {
    return randomBytes(byteLength).toString('base64url');
  }

  /**
   * SHA-256 of the token.
   *
   * Only the fingerprint is persisted. A read-only leak of the session table
   * therefore does not hand over live sessions, and unlike a password there is
   * no need for a slow KDF here — the token already has 256 bits of entropy, so
   * there is nothing to brute-force.
   */
  fingerprint(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  /**
   * Constant-time comparison.
   *
   * Node's `timingSafeEqual` throws on length mismatch — which would itself leak
   * length through the error path — so both sides are hashed to a fixed 32 bytes
   * first and the comparison is always over equal-length buffers.
   */
  timingSafeEqual(a: string, b: string): boolean {
    const left = createHash('sha256').update(a, 'utf8').digest();
    const right = createHash('sha256').update(b, 'utf8').digest();
    return nodeTimingSafeEqual(left, right);
  }
}

/**
 * A numeric one-time code.
 *
 * Uses rejection sampling rather than `% 10`: taking a modulus of a uniform byte
 * biases the low digits (256 is not a multiple of 10), which measurably shrinks
 * the search space of a six-digit code. Values of 250 and above are discarded
 * and redrawn.
 */
export function generateNumericOtp(length = 6): string {
  const digits: string[] = [];
  while (digits.length < length) {
    for (const byte of randomBytes(length)) {
      if (byte >= 250) continue;
      digits.push(String(byte % 10));
      if (digits.length === length) break;
    }
  }
  return digits.join('');
}
