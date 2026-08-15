import { describe, expect, it } from 'vitest';
import {
  WizardSectionId,
  WizardStepId,
  annotateProgress,
  deriveWizardSteps,
  type WizardProductConfiguration,
} from './wizard';

/** Configurations matching the seeded products. */
const PERSONAL: WizardProductConfiguration = {
  category: 'PERSONAL',
  requiresCollateral: false,
  requiresGuarantor: false,
  allowsCoBorrower: true,
  maxCoBorrowers: 1,
  allowsTrancheDisbursement: false,
  disburseToDealer: false,
};

const SALARY: WizardProductConfiguration = {
  category: 'SALARY',
  requiresCollateral: false,
  requiresGuarantor: false,
  allowsCoBorrower: false,
  maxCoBorrowers: 0,
  allowsTrancheDisbursement: false,
  disburseToDealer: false,
};

const HOUSING: WizardProductConfiguration = {
  category: 'HOUSING',
  requiresCollateral: true,
  requiresGuarantor: false,
  allowsCoBorrower: true,
  maxCoBorrowers: 3,
  allowsTrancheDisbursement: true,
  disburseToDealer: false,
};

const AUTO: WizardProductConfiguration = {
  category: 'AUTO',
  requiresCollateral: true,
  requiresGuarantor: false,
  allowsCoBorrower: true,
  maxCoBorrowers: 1,
  allowsTrancheDisbursement: false,
  disburseToDealer: true,
};

const MOTORCYCLE: WizardProductConfiguration = { ...AUTO, category: 'MOTORCYCLE' };

const stepIds = (config: WizardProductConfiguration, applicant = {}) =>
  deriveWizardSteps(config, applicant).map((step) => step.id);

const sectionIds = (config: WizardProductConfiguration, stepId: string, applicant = {}) =>
  deriveWizardSteps(config, applicant)
    .find((step) => step.id === stepId)
    ?.sections.map((s) => s.id) ?? [];

describe('steps common to every product', () => {
  it('always includes the core sequence in a stable order', () => {
    for (const config of [PERSONAL, SALARY, HOUSING, AUTO, MOTORCYCLE]) {
      const ids = stepIds(config);
      expect(ids[0]).toBe(WizardStepId.PRODUCT);
      expect(ids[1]).toBe(WizardStepId.AMOUNT);
      expect(ids[2]).toBe(WizardStepId.PERSONAL);
      // Consent is always last: it is agreement to everything above it.
      expect(ids[ids.length - 1]).toBe(WizardStepId.CONSENT);
      expect(ids[ids.length - 2]).toBe(WizardStepId.REVIEW);
      expect(ids).toContain(WizardStepId.EMPLOYMENT);
      expect(ids).toContain(WizardStepId.OBLIGATIONS);
      expect(ids).toContain(WizardStepId.DOCUMENTS);
    }
  });
});

describe('personal loan', () => {
  it('has no collateral step', () => {
    // The single clearest demonstration that steps come from configuration.
    expect(stepIds(PERSONAL)).not.toContain(WizardStepId.COLLATERAL);
  });

  it('offers a co-borrower but does not require one', () => {
    const parties = deriveWizardSteps(PERSONAL).find((s) => s.id === WizardStepId.PARTIES);
    const coBorrower = parties?.sections.find((s) => s.id === WizardSectionId.CO_BORROWER);
    expect(coBorrower?.isRequired).toBe(false);
  });

  it('has no payroll section', () => {
    expect(sectionIds(PERSONAL, WizardStepId.EMPLOYMENT)).not.toContain(WizardSectionId.PAYROLL);
  });
});

describe('salary loan', () => {
  it('adds a payroll section, because repayment is deducted at source', () => {
    expect(sectionIds(SALARY, WizardStepId.EMPLOYMENT)).toContain(WizardSectionId.PAYROLL);
  });

  it('has no collateral step', () => {
    expect(stepIds(SALARY)).not.toContain(WizardStepId.COLLATERAL);
  });

  it('omits the parties step entirely when no co-borrower is allowed', () => {
    // An empty step would be a dead end in the wizard.
    expect(stepIds(SALARY)).not.toContain(WizardStepId.PARTIES);
  });
});

describe('housing loan', () => {
  it('adds a property step labelled for the product', () => {
    const collateral = deriveWizardSteps(HOUSING).find((s) => s.id === WizardStepId.COLLATERAL);
    expect(collateral?.label).toBe('Property');
  });

  it('captures title and valuation', () => {
    const sections = sectionIds(HOUSING, WizardStepId.COLLATERAL);
    expect(sections).toContain(WizardSectionId.PROPERTY_DETAILS);
    expect(sections).toContain(WizardSectionId.PROPERTY_TITLE);
    expect(sections).toContain(WizardSectionId.PROPERTY_VALUATION);
  });

  it('adds a construction section only when the product supports tranches', () => {
    expect(sectionIds(HOUSING, WizardStepId.COLLATERAL)).toContain(WizardSectionId.CONSTRUCTION);
    const noTranches = { ...HOUSING, allowsTrancheDisbursement: false };
    expect(sectionIds(noTranches, WizardStepId.COLLATERAL)).not.toContain(
      WizardSectionId.CONSTRUCTION,
    );
  });

  it('does not ask for vehicle or dealer details', () => {
    const sections = sectionIds(HOUSING, WizardStepId.COLLATERAL);
    expect(sections).not.toContain(WizardSectionId.VEHICLE_DETAILS);
    expect(sections).not.toContain(WizardSectionId.DEALER_DETAILS);
  });

  it('requires spousal consent from a married applicant', () => {
    // The security may be conjugal property; a mortgage over it without the
    // spouse's consent is not enforceable.
    const sections = sectionIds(HOUSING, WizardStepId.PARTIES, { civilStatus: 'MARRIED' });
    expect(sections).toContain(WizardSectionId.SPOUSE_CONSENT);
  });

  it('does not ask for spousal consent from a single applicant', () => {
    const sections = sectionIds(HOUSING, WizardStepId.PARTIES, { civilStatus: 'SINGLE' });
    expect(sections).not.toContain(WizardSectionId.SPOUSE_CONSENT);
  });

  it('does not ask for spousal consent on an unsecured product, married or not', () => {
    const sections = sectionIds(PERSONAL, WizardStepId.PARTIES, { civilStatus: 'MARRIED' });
    expect(sections).not.toContain(WizardSectionId.SPOUSE_CONSENT);
  });
});

describe('auto and motorcycle loans', () => {
  it('label the collateral step for the unit being financed', () => {
    expect(
      deriveWizardSteps(AUTO).find((s) => s.id === WizardStepId.COLLATERAL)?.label,
    ).toBe('Vehicle');
    expect(
      deriveWizardSteps(MOTORCYCLE).find((s) => s.id === WizardStepId.COLLATERAL)?.label,
    ).toBe('Motorcycle');
  });

  it('capture dealer details because funds are released to the dealer', () => {
    expect(sectionIds(AUTO, WizardStepId.COLLATERAL)).toContain(WizardSectionId.DEALER_DETAILS);
  });

  it('omit the dealer section when the product pays the borrower directly', () => {
    const direct = { ...AUTO, disburseToDealer: false };
    expect(sectionIds(direct, WizardStepId.COLLATERAL)).not.toContain(
      WizardSectionId.DEALER_DETAILS,
    );
  });

  it('capture pricing and insurance', () => {
    const sections = sectionIds(AUTO, WizardStepId.COLLATERAL);
    expect(sections).toContain(WizardSectionId.VEHICLE_PRICING);
    expect(sections).toContain(WizardSectionId.INSURANCE);
  });

  it('do not ask for property title', () => {
    expect(sectionIds(AUTO, WizardStepId.COLLATERAL)).not.toContain(
      WizardSectionId.PROPERTY_TITLE,
    );
  });
});

describe('self-employed applicants', () => {
  it('describe a business rather than an employer', () => {
    const sections = sectionIds(PERSONAL, WizardStepId.EMPLOYMENT, { isSelfEmployed: true });
    expect(sections).toContain(WizardSectionId.BUSINESS_DETAILS);
    expect(sections).not.toContain(WizardSectionId.EMPLOYMENT_DETAILS);
  });

  it('still declare income', () => {
    expect(sectionIds(PERSONAL, WizardStepId.EMPLOYMENT, { isSelfEmployed: true })).toContain(
      WizardSectionId.INCOME_SOURCES,
    );
  });
});

describe('guarantor', () => {
  it('is required when the product demands one', () => {
    const withGuarantor = { ...PERSONAL, requiresGuarantor: true };
    const section = deriveWizardSteps(withGuarantor)
      .find((s) => s.id === WizardStepId.PARTIES)
      ?.sections.find((s) => s.id === WizardSectionId.GUARANTOR);
    expect(section?.isRequired).toBe(true);
  });
});

describe('annotateProgress', () => {
  const steps = deriveWizardSteps(PERSONAL);

  it('marks the first step current when nothing is complete', () => {
    const annotated = annotateProgress(steps, []);
    expect(annotated[0]?.state).toBe('current');
    expect(annotated[1]?.state).toBe('upcoming');
  });

  it('marks completed steps complete and the next one current', () => {
    const annotated = annotateProgress(steps, [WizardStepId.PRODUCT, WizardStepId.AMOUNT]);
    expect(annotated[0]?.state).toBe('complete');
    expect(annotated[1]?.state).toBe('complete');
    expect(annotated[2]?.state).toBe('current');
  });

  it('does not let a customer skip ahead into an upcoming step', () => {
    // Reaching collateral before stating an amount is exactly backwards: the
    // amount is part of what determines whether collateral is needed.
    const annotated = annotateProgress(steps, []);
    expect(annotated.filter((entry) => entry.navigable)).toHaveLength(1);
    expect(annotated.slice(1).every((entry) => !entry.navigable)).toBe(true);
  });

  it('lets a customer go back to a completed step', () => {
    const annotated = annotateProgress(steps, [WizardStepId.PRODUCT, WizardStepId.AMOUNT]);
    expect(annotated[0]?.navigable).toBe(true);
    expect(annotated[1]?.navigable).toBe(true);
  });

  it('covers every derived step exactly once', () => {
    expect(annotateProgress(steps, []).length).toBe(steps.length);
  });
});
