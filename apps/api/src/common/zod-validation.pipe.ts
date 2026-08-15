import { Injectable, type ArgumentMetadata, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Validates a request payload against a Zod schema.
 *
 * The schemas live in `@los/validation`, which is `platform:shared`, so the
 * browser form and the API boundary enforce the *same* definition of a valid
 * application rather than two definitions that drift.
 *
 * Zod rather than class-validator deliberately: the schemas have to run in a
 * browser bundle, and class-validator depends on decorator metadata that cannot
 * be shared with a React form.
 *
 * The ZodError is allowed to propagate — the global exception filter turns it
 * into the field-level error contract, so validation failures are shaped
 * identically wherever they occur.
 */
@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): T {
    // `parse`, not `safeParse`: the filter is the single place error shaping
    // happens, and swallowing it here would produce a second error format.
    return this.schema.parse(value);
  }
}

/** Convenience factory, so controllers read `@Body(zodBody(schema))`. */
export function zodBody<T>(schema: ZodType<T>): ZodValidationPipe<T> {
  return new ZodValidationPipe(schema);
}
