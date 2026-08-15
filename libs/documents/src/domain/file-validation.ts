/**
 * Upload validation.
 *
 * The governing principle: **the client is not trusted about anything.** Not the
 * filename, not the declared content type, not the size header. Each is
 * attacker-controlled, and each is a documented way to get a hostile file into a
 * document store that staff will later open.
 */

export const ALLOWED_DOCUMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/tiff',
] as const;

export type AllowedContentType = (typeof ALLOWED_DOCUMENT_TYPES)[number];

/**
 * Leading bytes that identify a format.
 *
 * Content type is sniffed from these rather than taken from the request,
 * because a `.pdf` name and a `application/pdf` header cost an attacker nothing.
 * What matters is what the bytes actually are — that is what a viewer, an OCR
 * pipeline, or a member of staff double-clicking will act on.
 */
const MAGIC_BYTES: { type: AllowedContentType; signature: number[]; offset: number }[] = [
  { type: 'application/pdf', signature: [0x25, 0x50, 0x44, 0x46], offset: 0 }, // %PDF
  { type: 'image/jpeg', signature: [0xff, 0xd8, 0xff], offset: 0 },
  { type: 'image/png', signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], offset: 0 },
  // HEIC/HEIF: 'ftyp' at offset 4, then a brand.
  { type: 'image/heic', signature: [0x66, 0x74, 0x79, 0x70], offset: 4 },
  { type: 'image/tiff', signature: [0x49, 0x49, 0x2a, 0x00], offset: 0 }, // little-endian
  { type: 'image/tiff', signature: [0x4d, 0x4d, 0x00, 0x2a], offset: 0 }, // big-endian
];

/** Sniffs the real content type, or null when it is not one we accept. */
export function detectContentType(bytes: Buffer): AllowedContentType | null {
  for (const candidate of MAGIC_BYTES) {
    const slice = bytes.subarray(candidate.offset, candidate.offset + candidate.signature.length);
    if (slice.length !== candidate.signature.length) continue;
    if (candidate.signature.every((byte, index) => slice[index] === byte)) {
      return candidate.type;
    }
  }
  return null;
}

export const FileRejection = {
  EMPTY: 'EMPTY',
  TOO_LARGE: 'TOO_LARGE',
  UNSUPPORTED_TYPE: 'UNSUPPORTED_TYPE',
  /** The bytes disagree with what the client claimed. */
  TYPE_MISMATCH: 'TYPE_MISMATCH',
  DANGEROUS_CONTENT: 'DANGEROUS_CONTENT',
} as const;
export type FileRejection = (typeof FileRejection)[keyof typeof FileRejection];

export interface FileValidationResult {
  valid: boolean;
  /** The sniffed type, which is what gets stored — never the declared one. */
  contentType: AllowedContentType | null;
  rejection?: FileRejection;
  message?: string;
}

export interface FileValidationOptions {
  maxBytes: number;
  /** What the client said it was sending. Compared, never trusted. */
  declaredContentType?: string;
}

/**
 * Validates an uploaded file.
 *
 * Order matters: size is checked before content, so an enormous upload is
 * rejected without hashing or scanning it.
 */
export function validateUpload(
  bytes: Buffer,
  options: FileValidationOptions,
): FileValidationResult {
  if (bytes.byteLength === 0) {
    return {
      valid: false,
      contentType: null,
      rejection: FileRejection.EMPTY,
      message: 'The file is empty.',
    };
  }

  if (bytes.byteLength > options.maxBytes) {
    const limitMb = Math.floor(options.maxBytes / (1024 * 1024));
    return {
      valid: false,
      contentType: null,
      rejection: FileRejection.TOO_LARGE,
      message: `Files must be ${limitMb} MB or smaller.`,
    };
  }

  const detected = detectContentType(bytes);

  if (!detected) {
    return {
      valid: false,
      contentType: null,
      rejection: FileRejection.UNSUPPORTED_TYPE,
      message: 'Upload a PDF or a photo (JPEG, PNG, HEIC or TIFF).',
    };
  }

  // A mismatch is reported rather than silently corrected. It is usually a
  // confused client, but it is also exactly what an upload attack looks like,
  // and the audit trail should carry the discrepancy.
  if (options.declaredContentType && !typesAgree(options.declaredContentType, detected)) {
    return {
      valid: false,
      contentType: detected,
      rejection: FileRejection.TYPE_MISMATCH,
      message: 'The file contents do not match the file type. Upload the original file.',
    };
  }

  if (detected === 'application/pdf' && containsActiveContent(bytes)) {
    return {
      valid: false,
      contentType: detected,
      rejection: FileRejection.DANGEROUS_CONTENT,
      message:
        'This PDF contains embedded scripts or actions and cannot be accepted. Print it to PDF and upload again.',
    };
  }

  return { valid: true, contentType: detected };
}

function typesAgree(declared: string, detected: AllowedContentType): boolean {
  const normalised = declared.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalised === detected) return true;
  // Browsers and phones are inconsistent about these two pairs, and rejecting a
  // genuine photo because a handset said `image/jpg` is a support call, not a
  // security win.
  if (normalised === 'image/jpg' && detected === 'image/jpeg') return true;
  if (normalised === 'image/heif' && detected === 'image/heic') return true;
  return false;
}

/**
 * Looks for active content in a PDF.
 *
 * A PDF can carry JavaScript, launch actions and embedded files. Staff open
 * these documents on internal machines, so a payslip that executes on open is a
 * genuine threat rather than a theoretical one.
 *
 * This is a conservative marker scan, not a parser — it will occasionally
 * reject a benign document that merely contains the string, and the message
 * tells the customer how to proceed. It is a first line of defence, not a
 * substitute for the virus scanner that runs after storage.
 */
function containsActiveContent(bytes: Buffer): boolean {
  // Only the head is scanned: these markers live in the document catalogue near
  // the start, and scanning 25 MB per upload for them is not worth the cost.
  const head = bytes.subarray(0, Math.min(bytes.byteLength, 512 * 1024)).toString('latin1');
  return /\/JavaScript|\/JS\b|\/Launch|\/EmbeddedFile|\/OpenAction/.test(head);
}

/**
 * Builds the object storage key for a document.
 *
 * Structure matters here. The key is derived entirely from server-side
 * identifiers — never from the uploaded filename, which is attacker-controlled
 * and is the classic path-traversal vector (`../../etc/passwd`). The original
 * name is kept in the database column, where it is data rather than a path.
 *
 * The date prefix keeps object listings navigable and makes lifecycle rules
 * (transition to cold storage after N years) expressible as a prefix.
 */
export function buildStorageKey(input: {
  applicationId: string;
  documentId: string;
  version: number;
  contentType: AllowedContentType;
  at?: Date;
}): string {
  const at = input.at ?? new Date();
  const year = at.getUTCFullYear();
  const month = String(at.getUTCMonth() + 1).padStart(2, '0');
  const extension = EXTENSIONS[input.contentType];

  return `applications/${year}/${month}/${input.applicationId}/${input.documentId}-v${input.version}.${extension}`;
}

const EXTENSIONS: Record<AllowedContentType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/tiff': 'tiff',
};

/**
 * Reduces a client filename to something safe to store and display.
 *
 * The result is never used as a path — `buildStorageKey` owns that — but it is
 * rendered in the UI and included in exports, so control characters and
 * directory separators are stripped regardless.
 */
export function sanitiseFileName(name: string): string {
  // Take the last path segment first, so `../../etc/passwd` becomes `passwd`
  // before anything else looks at it.
  const base = name.split(/[/\\]/).pop() ?? 'document';

  return (
    base
      // Control characters: they forge log lines and break CSV exports.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, '')
      // Illegal in Windows filenames, so a downloaded copy saves cleanly on a
      // staff machine.
      .replace(/[<>:"|?*]/g, '')
      .trim()
      .slice(0, 200) || 'document'
  );
}
