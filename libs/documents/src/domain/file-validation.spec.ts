import { describe, expect, it } from 'vitest';
import {
  FileRejection,
  buildStorageKey,
  detectContentType,
  sanitiseFileName,
  validateUpload,
} from './file-validation';

/** Minimal byte sequences carrying each format's signature. */
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 'latin1');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const TIFF = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00]);

describe('detectContentType', () => {
  it('identifies the formats we accept', () => {
    expect(detectContentType(PDF)).toBe('application/pdf');
    expect(detectContentType(JPEG)).toBe('image/jpeg');
    expect(detectContentType(PNG)).toBe('image/png');
    expect(detectContentType(TIFF)).toBe('image/tiff');
  });

  it('identifies HEIC by its ftyp box at offset 4', () => {
    const heic = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]),
      Buffer.from('ftypheic', 'latin1'),
    ]);
    expect(detectContentType(heic)).toBe('image/heic');
  });

  it('returns null for anything else', () => {
    expect(detectContentType(Buffer.from('MZ\x90\x00', 'latin1'))).toBeNull(); // a Windows exe
    expect(detectContentType(Buffer.from('<html>', 'latin1'))).toBeNull();
    expect(detectContentType(Buffer.from([]))).toBeNull();
  });

  it('is not fooled by a truncated signature', () => {
    expect(detectContentType(Buffer.from([0x89, 0x50]))).toBeNull();
  });
});

describe('validateUpload', () => {
  const options = { maxBytes: 25 * 1024 * 1024 };

  it('accepts a genuine PDF', () => {
    const result = validateUpload(PDF, options);
    expect(result.valid).toBe(true);
    expect(result.contentType).toBe('application/pdf');
  });

  it('rejects an empty file', () => {
    expect(validateUpload(Buffer.from([]), options).rejection).toBe(FileRejection.EMPTY);
  });

  it('rejects a file over the limit', () => {
    const result = validateUpload(Buffer.alloc(11), { maxBytes: 10 });
    expect(result.rejection).toBe(FileRejection.TOO_LARGE);
  });

  it('checks size before content, so a huge upload is not scanned', () => {
    // A 30 MB executable must be refused on size, not after sniffing it.
    const result = validateUpload(Buffer.alloc(30 * 1024 * 1024), options);
    expect(result.rejection).toBe(FileRejection.TOO_LARGE);
  });

  it('rejects an executable renamed to look like a document', () => {
    // The whole point of sniffing: `payslip.pdf` declaring `application/pdf`
    // while actually being a Windows executable.
    const result = validateUpload(Buffer.from('MZ\x90\x00\x03', 'latin1'), {
      ...options,
      declaredContentType: 'application/pdf',
    });
    expect(result.rejection).toBe(FileRejection.UNSUPPORTED_TYPE);
  });

  it('rejects a real file whose declared type disagrees with its bytes', () => {
    const result = validateUpload(PNG, { ...options, declaredContentType: 'application/pdf' });
    expect(result.rejection).toBe(FileRejection.TYPE_MISMATCH);
    // The sniffed type is still reported, so the audit trail records what was
    // actually sent.
    expect(result.contentType).toBe('image/png');
  });

  it('tolerates the image/jpg and image/heif spellings handsets send', () => {
    // Rejecting a genuine phone photo over a content-type spelling is a support
    // call, not a security win.
    expect(validateUpload(JPEG, { ...options, declaredContentType: 'image/jpg' }).valid).toBe(true);
  });

  it('ignores charset parameters on the declared type', () => {
    expect(
      validateUpload(PDF, { ...options, declaredContentType: 'application/pdf; charset=binary' })
        .valid,
    ).toBe(true);
  });

  it('rejects a PDF carrying JavaScript', () => {
    // Staff open these on internal machines, so a payslip that executes on open
    // is a real threat rather than a theoretical one.
    const hostile = Buffer.from('%PDF-1.7\n/OpenAction << /S /JavaScript /JS (app.alert(1)) >>\n', 'latin1');
    const result = validateUpload(hostile, options);
    expect(result.rejection).toBe(FileRejection.DANGEROUS_CONTENT);
  });

  it('rejects a PDF with an embedded file or launch action', () => {
    expect(
      validateUpload(Buffer.from('%PDF-1.7\n/Launch /F (cmd.exe)\n', 'latin1'), options).rejection,
    ).toBe(FileRejection.DANGEROUS_CONTENT);
    expect(
      validateUpload(Buffer.from('%PDF-1.7\n/EmbeddedFile 12 0 R\n', 'latin1'), options).rejection,
    ).toBe(FileRejection.DANGEROUS_CONTENT);
  });

  it('does not apply the PDF content scan to images', () => {
    // The markers are meaningless in an image, and an unlucky byte sequence
    // must not reject a genuine photo of a payslip.
    const image = Buffer.concat([JPEG, Buffer.from('/JavaScript', 'latin1')]);
    expect(validateUpload(image, options).valid).toBe(true);
  });
});

describe('buildStorageKey', () => {
  const at = new Date('2026-08-15T00:00:00Z');

  it('derives the key entirely from server-side identifiers', () => {
    const key = buildStorageKey({
      applicationId: 'app-1',
      documentId: 'doc-1',
      version: 1,
      contentType: 'application/pdf',
      at,
    });
    expect(key).toBe('applications/2026/08/app-1/doc-1-v1.pdf');
  });

  it('never incorporates a client filename', () => {
    // The classic path-traversal vector. The uploaded name lives in a database
    // column, where it is data rather than a path.
    const key = buildStorageKey({
      applicationId: 'app-1',
      documentId: 'doc-1',
      version: 2,
      contentType: 'image/jpeg',
      at,
    });
    expect(key).not.toContain('..');
    expect(key.endsWith('doc-1-v2.jpg')).toBe(true);
  });

  it('gives each version its own key, so nothing is overwritten', () => {
    const base = { applicationId: 'app-1', documentId: 'doc-1', contentType: 'application/pdf' as const, at };
    expect(buildStorageKey({ ...base, version: 1 })).not.toBe(
      buildStorageKey({ ...base, version: 2 }),
    );
  });
});

describe('sanitiseFileName', () => {
  it('keeps an ordinary name', () => {
    expect(sanitiseFileName('payslip-july.pdf')).toBe('payslip-july.pdf');
  });

  it('strips directory traversal to the final segment', () => {
    expect(sanitiseFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitiseFileName('..\\..\\windows\\system32\\cmd.exe')).toBe('cmd.exe');
  });

  it('removes control characters that could forge a log line', () => {
    expect(sanitiseFileName('payslip\n2026-07-01 INFO approved.pdf')).toBe(
      'payslip2026-07-01 INFO approved.pdf',
    );
  });

  it('removes characters that are illegal in a Windows filename', () => {
    expect(sanitiseFileName('re:port<1>.pdf')).toBe('report1.pdf');
  });

  it('bounds the length', () => {
    expect(sanitiseFileName(`${'a'.repeat(500)}.pdf`).length).toBeLessThanOrEqual(200);
  });

  it('falls back rather than producing an empty name', () => {
    expect(sanitiseFileName('///')).toBe('document');
    expect(sanitiseFileName('<<<>>>')).toBe('document');
  });
});
