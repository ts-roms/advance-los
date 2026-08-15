import { describe, expect, it } from 'vitest';
import {
  BlockingIssueCode,
  assessSubmissionReadiness,
  formatApplicationNumber,
  resolveApplicableDocuments,
  type DocumentRequirement,
  type SubmissionContext,
} from './submission';
import { deriveWizardSteps } from './wizard';

const NOW = new Date('2026-09-01T00:00:00Z');

const PERSONAL_STEPS = deriveWizardSteps({
  category: 'PERSONAL',
  requiresCollateral: false,
  requiresGuarantor: false,
  allowsCoBorrower: true,
  maxCoBorrowers: 1,
  allowsTrancheDisbursement: false,
  disburseToDealer: false,
});

function requirement(overrides: Partial<DocumentRequirement> = {}): DocumentRequirement {
  return {
    id: 'req-1',
    documentType: 'GOVERNMENT_ID',
    name: 'Government-issued ID',
    isMandatory: true,
    appliesToPartyRole: null,
    conditionExpression: null,
    maxAgeDays: null,
    minCount: 1,
    ...overrides,
  };
}

/** A context that is ready to submit; individual tests break one thing. */
function readyContext(overrides: Partial<SubmissionContext> = {}): SubmissionContext {
  return {
    steps: PERSONAL_STEPS,
    completedStepIds: PERSONAL_STEPS.map((step) => step.id),
    documentRequirements: [requirement()],
    uploadedDocuments: [{ documentType: 'GOVERNMENT_ID', status: 'VERIFIED', documentDate: null }],
    grantedConsentTypes: ['PRIVACY_POLICY', 'TERMS_OF_SERVICE', 'CREDIT_BUREAU_INQUIRY'],
    facts: {},
    requiresCollateral: false,
    collateralCount: 0,
    requiresGuarantor: false,
    guarantorCount: 0,
    now: NOW,
    ...overrides,
  };
}

describe('resolveApplicableDocuments', () => {
  const employed = requirement({
    documentType: 'CERTIFICATE_OF_EMPLOYMENT',
    name: 'Certificate of employment',
    conditionExpression: {
      op: 'in',
      left: { fact: 'employmentType' },
      right: { value: ['REGULAR', 'PROBATIONARY'] },
    },
  });
  const itr = requirement({
    documentType: 'INCOME_TAX_RETURN',
    name: 'Income tax return',
    conditionExpression: {
      op: 'in',
      left: { fact: 'employmentType' },
      right: { value: ['SELF_EMPLOYED', 'BUSINESS_OWNER'] },
    },
  });

  it('includes unconditional requirements', () => {
    expect(resolveApplicableDocuments([requirement()], {})).toHaveLength(1);
  });

  it('asks an employed applicant for a certificate of employment, not an ITR', () => {
    const applicable = resolveApplicableDocuments([employed, itr], { employmentType: 'REGULAR' });
    expect(applicable.map((r) => r.documentType)).toEqual(['CERTIFICATE_OF_EMPLOYMENT']);
  });

  it('asks a self-employed applicant for an ITR, not a certificate of employment', () => {
    const applicable = resolveApplicableDocuments([employed, itr], {
      employmentType: 'SELF_EMPLOYED',
    });
    expect(applicable.map((r) => r.documentType)).toEqual(['INCOME_TAX_RETURN']);
  });

  it('includes a requirement whose condition cannot be evaluated', () => {
    // Fail safe, not fail open: asking for a document that turns out to be
    // unnecessary costs an upload, while omitting a necessary one lets an
    // incomplete file reach credit assessment.
    const applicable = resolveApplicableDocuments([employed, itr], {});
    expect(applicable).toHaveLength(2);
  });
});

describe('assessSubmissionReadiness', () => {
  it('accepts a complete application', () => {
    const result = assessSubmissionReadiness(readyContext());
    expect(result.ready).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('does not require the review step to be complete', () => {
    // The customer is standing on Review when they press Submit; requiring it
    // first would be circular.
    const context = readyContext({
      completedStepIds: PERSONAL_STEPS.filter((s) => s.id !== 'REVIEW').map((s) => s.id),
    });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });

  it('reports each unfinished step with the step to return to', () => {
    const context = readyContext({ completedStepIds: ['PRODUCT', 'AMOUNT'] });
    const result = assessSubmissionReadiness(context);
    expect(result.ready).toBe(false);
    const incomplete = result.issues.filter((i) => i.code === BlockingIssueCode.INCOMPLETE_STEPS);
    expect(incomplete.length).toBeGreaterThan(0);
    expect(incomplete[0]?.stepId).toBeDefined();
  });

  it('reports every blocker at once rather than one at a time', () => {
    // Revealing them one per attempt turns submission into a guessing game.
    const context = readyContext({
      completedStepIds: [],
      uploadedDocuments: [],
      grantedConsentTypes: [],
    });
    const result = assessSubmissionReadiness(context);
    const codes = new Set(result.issues.map((issue) => issue.code));
    expect(codes.has(BlockingIssueCode.INCOMPLETE_STEPS)).toBe(true);
    expect(codes.has(BlockingIssueCode.MISSING_DOCUMENT)).toBe(true);
    expect(codes.has(BlockingIssueCode.MISSING_CONSENT)).toBe(true);
  });
});

describe('documents', () => {
  it('blocks on a missing mandatory document', () => {
    const result = assessSubmissionReadiness(readyContext({ uploadedDocuments: [] }));
    expect(result.issues.map((i) => i.code)).toContain(BlockingIssueCode.MISSING_DOCUMENT);
  });

  it('ignores an optional document', () => {
    const context = readyContext({
      documentRequirements: [requirement({ isMandatory: false })],
      uploadedDocuments: [],
    });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });

  it('distinguishes a rejected document from a missing one', () => {
    // Different problems need different instructions.
    const context = readyContext({
      uploadedDocuments: [{ documentType: 'GOVERNMENT_ID', status: 'REJECTED', documentDate: null }],
    });
    const result = assessSubmissionReadiness(context);
    expect(result.issues.map((i) => i.code)).toContain(BlockingIssueCode.DOCUMENT_REJECTED);
    expect(result.issues[0]?.message).toMatch(/replacement/i);
  });

  it('accepts a document that is uploaded but not yet reviewed', () => {
    // Submission must not wait on an internal review queue.
    const context = readyContext({
      uploadedDocuments: [{ documentType: 'GOVERNMENT_ID', status: 'UPLOADED', documentDate: null }],
    });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });

  it('enforces a minimum count', () => {
    const context = readyContext({
      documentRequirements: [requirement({ documentType: 'PAYSLIP', name: 'Payslips', minCount: 3 })],
      uploadedDocuments: [
        { documentType: 'PAYSLIP', status: 'UPLOADED', documentDate: null },
        { documentType: 'PAYSLIP', status: 'UPLOADED', documentDate: null },
      ],
    });
    const result = assessSubmissionReadiness(context);
    expect(result.issues.map((i) => i.code)).toContain(
      BlockingIssueCode.INSUFFICIENT_DOCUMENT_COUNT,
    );
    expect(result.issues[0]?.message).toContain('3 needed, 2 provided');
  });

  it('rejects a stale document', () => {
    // A payslip from last year is not evidence of current income.
    const context = readyContext({
      documentRequirements: [
        requirement({ documentType: 'PAYSLIP', name: 'Payslip', maxAgeDays: 90 }),
      ],
      uploadedDocuments: [
        { documentType: 'PAYSLIP', status: 'UPLOADED', documentDate: new Date('2026-01-01') },
      ],
    });
    const result = assessSubmissionReadiness(context);
    expect(result.issues.map((i) => i.code)).toContain(BlockingIssueCode.DOCUMENT_EXPIRED);
  });

  it('accepts a document within the age limit', () => {
    const context = readyContext({
      documentRequirements: [
        requirement({ documentType: 'PAYSLIP', name: 'Payslip', maxAgeDays: 90 }),
      ],
      uploadedDocuments: [
        { documentType: 'PAYSLIP', status: 'UPLOADED', documentDate: new Date('2026-08-15') },
      ],
    });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });

  it('treats a document with no date as current', () => {
    // A passport has no "issued recently" expectation; absent metadata must not
    // block submission.
    const context = readyContext({
      documentRequirements: [requirement({ maxAgeDays: 90 })],
      uploadedDocuments: [
        { documentType: 'GOVERNMENT_ID', status: 'UPLOADED', documentDate: null },
      ],
    });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });
});

describe('consent', () => {
  it('requires the bureau inquiry consent', () => {
    // Running a credit check without recorded consent is a regulatory breach,
    // so it is enforced here rather than trusted to a checkbox in the UI.
    const context = readyContext({
      grantedConsentTypes: ['PRIVACY_POLICY', 'TERMS_OF_SERVICE'],
    });
    const result = assessSubmissionReadiness(context);
    expect(result.issues.map((i) => i.subject)).toContain('CREDIT_BUREAU_INQUIRY');
  });

  it('reports every missing consent', () => {
    const result = assessSubmissionReadiness(readyContext({ grantedConsentTypes: [] }));
    const missing = result.issues.filter((i) => i.code === BlockingIssueCode.MISSING_CONSENT);
    expect(missing).toHaveLength(3);
  });
});

describe('structure', () => {
  it('requires collateral for a secured product', () => {
    const context = readyContext({ requiresCollateral: true, collateralCount: 0 });
    const result = assessSubmissionReadiness(context);
    expect(result.issues.map((i) => i.code)).toContain(BlockingIssueCode.MISSING_COLLATERAL);
  });

  it('is satisfied once collateral is present', () => {
    const context = readyContext({ requiresCollateral: true, collateralCount: 1 });
    expect(assessSubmissionReadiness(context).ready).toBe(true);
  });

  it('requires a guarantor when the product demands one', () => {
    const context = readyContext({ requiresGuarantor: true, guarantorCount: 0 });
    expect(assessSubmissionReadiness(context).issues.map((i) => i.code)).toContain(
      BlockingIssueCode.MISSING_GUARANTOR,
    );
  });
});

describe('formatApplicationNumber', () => {
  it('pads the sequence to six digits', () => {
    expect(formatApplicationNumber(2026, 123)).toBe('APP-2026-000123');
    expect(formatApplicationNumber(2026, 1)).toBe('APP-2026-000001');
  });

  it('does not truncate a sequence beyond six digits', () => {
    expect(formatApplicationNumber(2026, 1234567)).toBe('APP-2026-1234567');
  });
});
