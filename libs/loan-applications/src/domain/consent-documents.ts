import { createHash } from 'node:crypto';

/**
 * The consent documents a customer agrees to, versioned.
 *
 * Consent rows store the version and a hash of the exact text presented,
 * because "the customer agreed" is only provable if we can show *what* they
 * agreed to. A consent recorded against text nobody can reproduce is a checkbox,
 * not consent.
 *
 * The texts here are development placeholders; production text comes from Legal
 * and changes through a review process. What must not change is the mechanism:
 * bumping a version creates a new entry, never edits one, so a consent captured
 * against v1 remains provable after v2 ships.
 */

export interface ConsentDocument {
  type: string;
  version: string;
  title: string;
  /** The canonical text the hash is computed over. */
  text: string;
}

const DOCUMENTS: ConsentDocument[] = [
  {
    type: 'PRIVACY_POLICY',
    version: '2026-01',
    title: 'Privacy Policy',
    text:
      'We collect and process your personal information to assess your application, ' +
      'service your loan, and meet our legal obligations. We retain it for the period ' +
      'required by law and never sell it. You may request a copy of your data or ask ' +
      'us to correct it at any time.',
  },
  {
    type: 'TERMS_OF_SERVICE',
    version: '2026-01',
    title: 'Terms of Service',
    text:
      'By using this service you confirm the information you provide is true and ' +
      'complete. Providing false information is grounds for declining an application ' +
      'and may constitute an offence. Loan approval is subject to credit assessment.',
  },
  {
    type: 'CREDIT_BUREAU_INQUIRY',
    version: '2026-01',
    title: 'Credit Bureau Inquiry Consent',
    text:
      'You authorise us to obtain your credit report from accredited credit bureaus ' +
      'for the purpose of assessing this application, and to report the conduct of ' +
      'any resulting loan account to those bureaus as required by law.',
  },
];

/** SHA-256 of the canonical text, hex-encoded. What the consent row stores. */
export function hashConsentText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function listConsentDocuments(): (ConsentDocument & { hash: string })[] {
  return DOCUMENTS.map((document) => ({ ...document, hash: hashConsentText(document.text) }));
}

export function findConsentDocument(type: string): (ConsentDocument & { hash: string }) | null {
  const document = DOCUMENTS.find((candidate) => candidate.type === type);
  return document ? { ...document, hash: hashConsentText(document.text) } : null;
}
