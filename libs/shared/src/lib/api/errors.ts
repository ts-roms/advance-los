/**
 * The API error contract.
 *
 * One shape for every failure, so a client has exactly one thing to parse and a
 * form has exactly one way to attach messages to fields.
 *
 * Two properties are load-bearing:
 *
 * - `code` is stable and machine-readable. Clients branch on it. Human-readable
 *   `message` text is free to change without breaking a caller.
 * - `traceId` is always present. When a customer calls support about a failed
 *   submission, that string is what turns "it didn't work" into a specific
 *   request in the logs.
 *
 * Internal detail — stack traces, SQL, provider payloads — never crosses this
 * boundary. It is logged against the same `traceId` instead.
 */

export interface ApiFieldError {
  /** Dotted path into the request body, e.g. `employment.monthlyIncome`. */
  field: string;
  /** Stable machine-readable reason, e.g. `REQUIRED`, `OUT_OF_RANGE`. */
  code: string;
  message: string;
}

export interface ApiErrorResponse {
  statusCode: number;
  code: ApiErrorCode | string;
  message: string;
  errors?: ApiFieldError[];
  traceId: string;
  timestamp: string;
  path?: string;
}

/**
 * Canonical error codes.
 *
 * Grouped by concern. A new code is additive; renaming one is a breaking API
 * change and needs versioning.
 */
export const ApiErrorCode = {
  // --- Generic --------------------------------------------------------------
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',

  // --- Authentication and authorisation -------------------------------------
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  MFA_REQUIRED: 'MFA_REQUIRED',
  MFA_INVALID: 'MFA_INVALID',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_ATTEMPTS_EXCEEDED: 'OTP_ATTEMPTS_EXCEEDED',
  FORBIDDEN: 'FORBIDDEN',
  INSUFFICIENT_PERMISSION: 'INSUFFICIENT_PERMISSION',
  INSUFFICIENT_APPROVAL_AUTHORITY: 'INSUFFICIENT_APPROVAL_AUTHORITY',
  SELF_APPROVAL_FORBIDDEN: 'SELF_APPROVAL_FORBIDDEN',

  // --- Idempotency ----------------------------------------------------------
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  /** Same key, different body — a client defect, not a retry. */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  IDEMPOTENT_REQUEST_IN_PROGRESS: 'IDEMPOTENT_REQUEST_IN_PROGRESS',

  // --- Customer and KYC -----------------------------------------------------
  CUSTOMER_NOT_FOUND: 'CUSTOMER_NOT_FOUND',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  MOBILE_ALREADY_REGISTERED: 'MOBILE_ALREADY_REGISTERED',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  MOBILE_NOT_VERIFIED: 'MOBILE_NOT_VERIFIED',
  KYC_NOT_VERIFIED: 'KYC_NOT_VERIFIED',
  KYC_EXPIRED: 'KYC_EXPIRED',
  DUPLICATE_IDENTITY_DOCUMENT: 'DUPLICATE_IDENTITY_DOCUMENT',

  // --- Products -------------------------------------------------------------
  PRODUCT_NOT_FOUND: 'PRODUCT_NOT_FOUND',
  PRODUCT_NOT_AVAILABLE: 'PRODUCT_NOT_AVAILABLE',
  NO_EFFECTIVE_PRODUCT_VERSION: 'NO_EFFECTIVE_PRODUCT_VERSION',
  AMOUNT_OUT_OF_RANGE: 'AMOUNT_OUT_OF_RANGE',
  TERM_OUT_OF_RANGE: 'TERM_OUT_OF_RANGE',
  TERM_NOT_ALLOWED: 'TERM_NOT_ALLOWED',

  // --- Applications ---------------------------------------------------------
  APPLICATION_NOT_FOUND: 'APPLICATION_NOT_FOUND',
  APPLICATION_VALIDATION_ERROR: 'APPLICATION_VALIDATION_ERROR',
  /** The requested transition is not legal from the current status. */
  INVALID_STATUS_TRANSITION: 'INVALID_STATUS_TRANSITION',
  APPLICATION_NOT_EDITABLE: 'APPLICATION_NOT_EDITABLE',
  INCOMPLETE_APPLICATION: 'INCOMPLETE_APPLICATION',
  MISSING_REQUIRED_DOCUMENTS: 'MISSING_REQUIRED_DOCUMENTS',
  MISSING_REQUIRED_CONSENT: 'MISSING_REQUIRED_CONSENT',
  ELIGIBILITY_NOT_MET: 'ELIGIBILITY_NOT_MET',
  OFFER_EXPIRED: 'OFFER_EXPIRED',

  // --- Documents ------------------------------------------------------------
  DOCUMENT_NOT_FOUND: 'DOCUMENT_NOT_FOUND',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  VIRUS_DETECTED: 'VIRUS_DETECTED',
  DOCUMENT_EXPIRED: 'DOCUMENT_EXPIRED',

  // --- Credit and decisioning -----------------------------------------------
  CREDIT_ASSESSMENT_FAILED: 'CREDIT_ASSESSMENT_FAILED',
  INSUFFICIENT_INCOME_DATA: 'INSUFFICIENT_INCOME_DATA',
  BUREAU_UNAVAILABLE: 'BUREAU_UNAVAILABLE',
  DECISION_ALREADY_RECORDED: 'DECISION_ALREADY_RECORDED',

  // --- Money movement -------------------------------------------------------
  CURRENCY_MISMATCH: 'CURRENCY_MISMATCH',
  DISBURSEMENT_BLOCKED_BY_CONDITION: 'DISBURSEMENT_BLOCKED_BY_CONDITION',
  PAYMENT_PROVIDER_ERROR: 'PAYMENT_PROVIDER_ERROR',
} as const;

export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

/** Narrows an unknown response body to the error contract. */
export function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['statusCode'] === 'number' &&
    typeof candidate['code'] === 'string' &&
    typeof candidate['message'] === 'string' &&
    typeof candidate['traceId'] === 'string'
  );
}

/**
 * Reshapes field errors into the `{ field: message }` map React Hook Form's
 * `setError` expects, so a server-side rejection lands on the right input.
 */
export function toFieldErrorMap(response: ApiErrorResponse): Record<string, string> {
  const map: Record<string, string> = {};
  for (const error of response.errors ?? []) {
    // First error per field wins: showing three messages under one input is
    // noise, and the first is invariably the most actionable.
    map[error.field] ??= error.message;
  }
  return map;
}
