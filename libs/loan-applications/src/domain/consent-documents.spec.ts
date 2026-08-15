import { describe, expect, it } from 'vitest';
import { REQUIRED_CONSENTS } from './submission';
import {
  findConsentDocument,
  hashConsentText,
  listConsentDocuments,
} from './consent-documents';

describe('consent documents', () => {
  it('provides a document for every consent submission requires', () => {
    // If a required consent has no document, an application can never satisfy
    // it and no customer can ever submit. That is a configuration failure this
    // test converts into a build failure.
    for (const type of REQUIRED_CONSENTS) {
      const document = findConsentDocument(type);
      expect(document, `no consent document for ${type}`).not.toBeNull();
      expect(document?.text.length ?? 0).toBeGreaterThan(50);
      expect(document?.version).toBeTruthy();
    }
  });

  it('hashes the exact text, so agreement stays provable', () => {
    for (const document of listConsentDocuments()) {
      expect(document.hash).toBe(hashConsentText(document.text));
      expect(document.hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('changes the hash when the text changes by one character', () => {
    // The property the whole mechanism rests on: a consent captured against v1
    // is distinguishable from one captured against any revision.
    const original = hashConsentText('You authorise us to obtain your credit report.');
    const revised = hashConsentText('You authorise us to obtain your credit report!');
    expect(original).not.toBe(revised);
  });

  it('returns null for an unknown type rather than inventing one', () => {
    expect(findConsentDocument('MARKETING_SPAM')).toBeNull();
  });
});
