import type { LoanProductCategory } from '@los/shared';

/**
 * Application wizard step derivation.
 *
 * The wizard is not five wizards behind a switch. There is one derivation
 * function, and it reads the product version's configuration to decide which
 * steps and sections a given application needs:
 *
 *   - a personal loan has no collateral step at all
 *   - a salary loan gains a payroll section inside employment
 *   - a housing loan gains property, valuation and co-borrower sections
 *   - auto and motorcycle gain dealer and vehicle sections
 *
 * Every one of those differences comes from a column or a flag, never from the
 * product code. Adding a sixth product means inserting configuration; this file
 * does not change.
 *
 * Pure and synchronous — the same function drives the customer portal's stepper,
 * the staff portal's completeness view, and the submission validator, so the
 * three cannot disagree about what a complete application looks like.
 */

export const WizardStepId = {
  PRODUCT: 'PRODUCT',
  AMOUNT: 'AMOUNT',
  PERSONAL: 'PERSONAL',
  EMPLOYMENT: 'EMPLOYMENT',
  OBLIGATIONS: 'OBLIGATIONS',
  COLLATERAL: 'COLLATERAL',
  PARTIES: 'PARTIES',
  DOCUMENTS: 'DOCUMENTS',
  REVIEW: 'REVIEW',
  CONSENT: 'CONSENT',
} as const;
export type WizardStepId = (typeof WizardStepId)[keyof typeof WizardStepId];

export const WizardSectionId = {
  PRODUCT_SELECTION: 'PRODUCT_SELECTION',
  LOAN_AMOUNT: 'LOAN_AMOUNT',
  REPAYMENT_TERM: 'REPAYMENT_TERM',
  LOAN_PURPOSE: 'LOAN_PURPOSE',

  IDENTITY: 'IDENTITY',
  CONTACT: 'CONTACT',
  ADDRESS: 'ADDRESS',
  DEPENDENTS: 'DEPENDENTS',

  EMPLOYMENT_DETAILS: 'EMPLOYMENT_DETAILS',
  /** Employer, payroll bank and cut-off — salary loans are underwritten on this. */
  PAYROLL: 'PAYROLL',
  BUSINESS_DETAILS: 'BUSINESS_DETAILS',
  INCOME_SOURCES: 'INCOME_SOURCES',

  EXISTING_LIABILITIES: 'EXISTING_LIABILITIES',
  BANK_ACCOUNTS: 'BANK_ACCOUNTS',

  PROPERTY_DETAILS: 'PROPERTY_DETAILS',
  PROPERTY_TITLE: 'PROPERTY_TITLE',
  PROPERTY_VALUATION: 'PROPERTY_VALUATION',
  CONSTRUCTION: 'CONSTRUCTION',

  VEHICLE_DETAILS: 'VEHICLE_DETAILS',
  DEALER_DETAILS: 'DEALER_DETAILS',
  VEHICLE_PRICING: 'VEHICLE_PRICING',
  INSURANCE: 'INSURANCE',

  CO_BORROWER: 'CO_BORROWER',
  GUARANTOR: 'GUARANTOR',
  SPOUSE_CONSENT: 'SPOUSE_CONSENT',

  DOCUMENT_UPLOAD: 'DOCUMENT_UPLOAD',
  REVIEW_SUMMARY: 'REVIEW_SUMMARY',
  DISCLOSURE: 'DISCLOSURE',
  CONSENTS: 'CONSENTS',
} as const;
export type WizardSectionId = (typeof WizardSectionId)[keyof typeof WizardSectionId];

export interface WizardSection {
  id: WizardSectionId;
  label: string;
  /** False for sections a customer may skip, such as optional dependants. */
  isRequired: boolean;
  /** Why this section appeared, for the staff-facing explanation. */
  reason?: string;
}

export interface WizardStep {
  id: WizardStepId;
  label: string;
  description: string;
  sections: WizardSection[];
}

/**
 * The subset of product configuration the wizard depends on.
 *
 * Narrower than the full product version on purpose: it makes the dependency
 * explicit and lets the tests construct a shape by hand rather than assembling
 * an entire version row.
 */
export interface WizardProductConfiguration {
  category: LoanProductCategory;
  requiresCollateral: boolean;
  requiresGuarantor: boolean;
  allowsCoBorrower: boolean;
  maxCoBorrowers: number;
  allowsTrancheDisbursement: boolean;
  disburseToDealer: boolean;
}

/** Applicant facts that can add a section. */
export interface WizardApplicantContext {
  /** A married applicant needs spousal consent on a secured loan. */
  civilStatus?: string | null;
  /** Self-employed applicants describe a business rather than an employer. */
  isSelfEmployed?: boolean;
}

function section(
  id: WizardSectionId,
  label: string,
  isRequired = true,
  reason?: string,
): WizardSection {
  return reason ? { id, label, isRequired, reason } : { id, label, isRequired };
}

/**
 * Derives the steps for an application.
 *
 * The order is fixed — customers and staff both rely on it being stable — but
 * membership is not.
 */
export function deriveWizardSteps(
  product: WizardProductConfiguration,
  applicant: WizardApplicantContext = {},
): WizardStep[] {
  const steps: WizardStep[] = [];

  steps.push({
    id: WizardStepId.PRODUCT,
    label: 'Loan product',
    description: 'Choose the loan you want to apply for.',
    sections: [section(WizardSectionId.PRODUCT_SELECTION, 'Product')],
  });

  steps.push({
    id: WizardStepId.AMOUNT,
    label: 'Amount and term',
    description: 'How much you need and how long you want to repay.',
    sections: [
      section(WizardSectionId.LOAN_AMOUNT, 'Loan amount'),
      section(WizardSectionId.REPAYMENT_TERM, 'Repayment term'),
      section(WizardSectionId.LOAN_PURPOSE, 'Purpose', false),
    ],
  });

  steps.push({
    id: WizardStepId.PERSONAL,
    label: 'Personal information',
    description: 'Your identity and contact details.',
    sections: [
      section(WizardSectionId.IDENTITY, 'Identity'),
      section(WizardSectionId.CONTACT, 'Contact details'),
      section(WizardSectionId.ADDRESS, 'Address'),
      section(WizardSectionId.DEPENDENTS, 'Dependants', false),
    ],
  });

  // --- Employment and income -------------------------------------------------
  const employmentSections: WizardSection[] = [];
  if (applicant.isSelfEmployed) {
    employmentSections.push(
      section(
        WizardSectionId.BUSINESS_DETAILS,
        'Business details',
        true,
        'Applicant is self-employed.',
      ),
    );
  } else {
    employmentSections.push(section(WizardSectionId.EMPLOYMENT_DETAILS, 'Employment'));
  }

  if (product.category === 'SALARY') {
    // A salary loan is repaid by deduction at source, so payroll details are
    // not a nicety — they are how the loan gets collected.
    employmentSections.push(
      section(
        WizardSectionId.PAYROLL,
        'Payroll details',
        true,
        'Repayments for this product are deducted from payroll.',
      ),
    );
  }

  employmentSections.push(section(WizardSectionId.INCOME_SOURCES, 'Income'));

  steps.push({
    id: WizardStepId.EMPLOYMENT,
    label: 'Employment and income',
    description: 'Where your income comes from.',
    sections: employmentSections,
  });

  steps.push({
    id: WizardStepId.OBLIGATIONS,
    label: 'Financial obligations',
    description: 'Loans and credit you are already repaying.',
    sections: [
      section(WizardSectionId.EXISTING_LIABILITIES, 'Existing obligations'),
      section(WizardSectionId.BANK_ACCOUNTS, 'Bank account'),
    ],
  });

  // --- Collateral, only where the product secures the loan -------------------
  if (product.requiresCollateral) {
    steps.push({
      id: WizardStepId.COLLATERAL,
      label: collateralLabel(product.category),
      description: collateralDescription(product.category),
      sections: collateralSections(product),
    });
  }

  // --- Additional parties ----------------------------------------------------
  const partySections: WizardSection[] = [];

  if (product.allowsCoBorrower && product.maxCoBorrowers > 0) {
    partySections.push(
      section(
        WizardSectionId.CO_BORROWER,
        'Co-borrower',
        false,
        `This product allows up to ${product.maxCoBorrowers} co-borrower(s).`,
      ),
    );
  }

  if (product.requiresGuarantor) {
    partySections.push(
      section(WizardSectionId.GUARANTOR, 'Guarantor', true, 'This product requires a guarantor.'),
    );
  }

  // Spousal consent applies to secured lending by a married applicant: the
  // security may be conjugal property, and a mortgage over it without the
  // spouse's consent is not enforceable.
  if (product.requiresCollateral && applicant.civilStatus === 'MARRIED') {
    partySections.push(
      section(
        WizardSectionId.SPOUSE_CONSENT,
        'Spousal consent',
        true,
        'Married applicant pledging collateral.',
      ),
    );
  }

  if (partySections.length > 0) {
    steps.push({
      id: WizardStepId.PARTIES,
      label: 'Other parties',
      description: 'Anyone else involved in this loan.',
      sections: partySections,
    });
  }

  steps.push({
    id: WizardStepId.DOCUMENTS,
    label: 'Documents',
    description: 'Upload what we need to assess your application.',
    sections: [section(WizardSectionId.DOCUMENT_UPLOAD, 'Required documents')],
  });

  steps.push({
    id: WizardStepId.REVIEW,
    label: 'Review',
    description: 'Check everything before you submit.',
    sections: [section(WizardSectionId.REVIEW_SUMMARY, 'Summary')],
  });

  steps.push({
    id: WizardStepId.CONSENT,
    label: 'Consent',
    description: 'Agree to the terms and the checks we need to run.',
    sections: [
      section(WizardSectionId.DISCLOSURE, 'Disclosure statement'),
      section(WizardSectionId.CONSENTS, 'Consents'),
    ],
  });

  return steps;
}

function collateralLabel(category: LoanProductCategory): string {
  switch (category) {
    case 'HOUSING':
      return 'Property';
    case 'AUTO':
      return 'Vehicle';
    case 'MOTORCYCLE':
      return 'Motorcycle';
    default:
      return 'Collateral';
  }
}

function collateralDescription(category: LoanProductCategory): string {
  switch (category) {
    case 'HOUSING':
      return 'The property that will secure this loan.';
    case 'AUTO':
    case 'MOTORCYCLE':
      return 'The unit you are financing.';
    default:
      return 'The asset securing this loan.';
  }
}

function collateralSections(product: WizardProductConfiguration): WizardSection[] {
  switch (product.category) {
    case 'HOUSING': {
      const sections = [
        section(WizardSectionId.PROPERTY_DETAILS, 'Property details'),
        section(WizardSectionId.PROPERTY_TITLE, 'Title'),
        section(WizardSectionId.PROPERTY_VALUATION, 'Valuation'),
      ];
      if (product.allowsTrancheDisbursement) {
        // Construction lending releases funds against progress, so the wizard
        // has to capture whether this is a build and how far along it is.
        sections.push(
          section(
            WizardSectionId.CONSTRUCTION,
            'Construction details',
            false,
            'This product supports staged release for construction.',
          ),
        );
      }
      return sections;
    }

    case 'AUTO':
    case 'MOTORCYCLE': {
      const sections = [section(WizardSectionId.VEHICLE_DETAILS, 'Unit details')];
      if (product.disburseToDealer) {
        sections.push(
          section(
            WizardSectionId.DEALER_DETAILS,
            'Dealer',
            true,
            'Funds for this product are released to the dealer.',
          ),
        );
      }
      sections.push(
        section(WizardSectionId.VEHICLE_PRICING, 'Price and down payment'),
        section(WizardSectionId.INSURANCE, 'Insurance'),
      );
      return sections;
    }

    default:
      return [section(WizardSectionId.PROPERTY_VALUATION, 'Collateral details')];
  }
}

/**
 * Marks up derived steps with the customer's progress.
 *
 * A step is navigable when it is complete, or when it is the first incomplete
 * one. Allowing free navigation into a later step would let a customer reach
 * collateral before stating an amount, and the amount is what determines whether
 * collateral is needed at all.
 */
export function annotateProgress(
  steps: readonly WizardStep[],
  completedStepIds: readonly string[],
): { step: WizardStep; state: 'complete' | 'current' | 'upcoming'; navigable: boolean }[] {
  const completed = new Set(completedStepIds);
  let currentAssigned = false;

  return steps.map((step) => {
    if (completed.has(step.id)) {
      return { step, state: 'complete' as const, navigable: true };
    }
    if (!currentAssigned) {
      currentAssigned = true;
      return { step, state: 'current' as const, navigable: true };
    }
    return { step, state: 'upcoming' as const, navigable: false };
  });
}
