import { describe, expect, it } from 'vitest';
import { ApplicationStatus } from '@los/shared';
import {
  InvalidStatusTransitionError,
  allowedTransitionsFrom,
  assertTransition,
  canTransition,
  isCustomerEditable,
  isDecided,
  isWithInstitution,
} from './status';

describe('the happy path', () => {
  it('runs from draft to disbursed', () => {
    const path: ApplicationStatus[] = [
      ApplicationStatus.DRAFT,
      ApplicationStatus.SUBMITTED,
      ApplicationStatus.KYC_REVIEW,
      ApplicationStatus.DOCUMENT_REVIEW,
      ApplicationStatus.CREDIT_ASSESSMENT,
      ApplicationStatus.PENDING_APPROVAL,
      ApplicationStatus.APPROVED,
      ApplicationStatus.OFFER_ACCEPTED,
      ApplicationStatus.CONTRACT_SIGNED,
      ApplicationStatus.DISBURSED,
    ];

    for (let i = 0; i < path.length - 1; i += 1) {
      const from = path[i] as ApplicationStatus;
      const to = path[i + 1] as ApplicationStatus;
      expect(canTransition(from, to), `${from} -> ${to}`).toBe(true);
    }
  });
});

describe('terminal states', () => {
  it.each([ApplicationStatus.REJECTED, ApplicationStatus.CANCELLED, ApplicationStatus.DISBURSED, ApplicationStatus.EXPIRED])(
    '%s permits no further transition',
    (status) => {
      expect(allowedTransitionsFrom(status)).toEqual([]);
    },
  );

  it('cannot reopen a declined application', () => {
    // Reversing a decline is a new application, so the original decision and its
    // reasons survive intact.
    expect(canTransition(ApplicationStatus.REJECTED, ApplicationStatus.CREDIT_ASSESSMENT)).toBe(false);
    expect(canTransition(ApplicationStatus.REJECTED, ApplicationStatus.APPROVED)).toBe(false);
  });

  it('cannot re-disburse', () => {
    expect(canTransition(ApplicationStatus.DISBURSED, ApplicationStatus.CONTRACT_SIGNED)).toBe(false);
    expect(canTransition(ApplicationStatus.DISBURSED, ApplicationStatus.DISBURSED)).toBe(false);
  });
});

describe('illegal shortcuts', () => {
  it('cannot approve straight from draft', () => {
    expect(canTransition(ApplicationStatus.DRAFT, ApplicationStatus.APPROVED)).toBe(false);
  });

  it('cannot disburse without a signed contract', () => {
    expect(canTransition(ApplicationStatus.APPROVED, ApplicationStatus.DISBURSED)).toBe(false);
    expect(canTransition(ApplicationStatus.OFFER_ACCEPTED, ApplicationStatus.DISBURSED)).toBe(false);
  });

  it('cannot skip approval', () => {
    expect(canTransition(ApplicationStatus.CREDIT_ASSESSMENT, ApplicationStatus.APPROVED)).toBe(false);
  });

  it('cannot approve twice', () => {
    expect(canTransition(ApplicationStatus.APPROVED, ApplicationStatus.APPROVED)).toBe(false);
  });

  it('has no self-transitions anywhere', () => {
    for (const status of Object.values(ApplicationStatus)) {
      expect(allowedTransitionsFrom(status)).not.toContain(status);
    }
  });
});

describe('legitimate loops', () => {
  it('returns to the customer when a document is rejected', () => {
    expect(canTransition(ApplicationStatus.DOCUMENT_REVIEW, ApplicationStatus.SUBMITTED)).toBe(true);
  });

  it('returns an approval request for more information', () => {
    expect(canTransition(ApplicationStatus.PENDING_APPROVAL, ApplicationStatus.MANUAL_REVIEW)).toBe(true);
  });

  it('promotes a conditional approval once conditions are met', () => {
    expect(canTransition(ApplicationStatus.CONDITIONALLY_APPROVED, ApplicationStatus.APPROVED)).toBe(true);
  });

  it('allows a re-assessment after manual review', () => {
    expect(canTransition(ApplicationStatus.MANUAL_REVIEW, ApplicationStatus.CREDIT_ASSESSMENT)).toBe(true);
  });
});

describe('cancellation', () => {
  it('is available from every non-terminal state', () => {
    const nonTerminal = Object.values(ApplicationStatus).filter(
      (status) => allowedTransitionsFrom(status).length > 0,
    );
    for (const status of nonTerminal) {
      expect(canTransition(status, ApplicationStatus.CANCELLED), `${status} -> CANCELLED`).toBe(true);
    }
  });
});

describe('assertTransition', () => {
  it('permits a legal move', () => {
    expect(() => assertTransition(ApplicationStatus.DRAFT, ApplicationStatus.SUBMITTED)).not.toThrow();
  });

  it('throws on an illegal move', () => {
    expect(() => assertTransition(ApplicationStatus.DRAFT, ApplicationStatus.DISBURSED)).toThrow(
      InvalidStatusTransitionError,
    );
  });

  it('names the legal moves, so the error is actionable', () => {
    try {
      assertTransition(ApplicationStatus.DRAFT, ApplicationStatus.APPROVED);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as Error).message).toContain('SUBMITTED');
    }
  });

  it('says plainly that a terminal state is final', () => {
    try {
      assertTransition(ApplicationStatus.REJECTED, ApplicationStatus.APPROVED);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as Error).message).toContain('final');
    }
  });
});

describe('predicates', () => {
  it('lets the customer edit only a draft', () => {
    // Once submitted, the application is evidence a credit decision rests on.
    expect(isCustomerEditable(ApplicationStatus.DRAFT)).toBe(true);
    for (const status of Object.values(ApplicationStatus).filter((s) => s !== ApplicationStatus.DRAFT)) {
      expect(isCustomerEditable(status), status).toBe(false);
    }
  });

  it('identifies work sitting with the institution', () => {
    expect(isWithInstitution(ApplicationStatus.CREDIT_ASSESSMENT)).toBe(true);
    expect(isWithInstitution(ApplicationStatus.DRAFT)).toBe(false);
    expect(isWithInstitution(ApplicationStatus.APPROVED)).toBe(false);
  });

  it('identifies a decision, favourable or not', () => {
    expect(isDecided(ApplicationStatus.APPROVED)).toBe(true);
    expect(isDecided(ApplicationStatus.CONDITIONALLY_APPROVED)).toBe(true);
    expect(isDecided(ApplicationStatus.REJECTED)).toBe(true);
    expect(isDecided(ApplicationStatus.PENDING_APPROVAL)).toBe(false);
  });
});

describe('completeness', () => {
  it('declares transitions for every status in the enum', () => {
    // A status added to the schema without a transition list would otherwise
    // silently become terminal.
    for (const status of Object.values(ApplicationStatus)) {
      expect(() => allowedTransitionsFrom(status)).not.toThrow();
      expect(Array.isArray(allowedTransitionsFrom(status)), status).toBe(true);
    }
  });

  it('only ever targets real statuses', () => {
    const known = new Set<string>(Object.values(ApplicationStatus));
    for (const status of Object.values(ApplicationStatus)) {
      for (const target of allowedTransitionsFrom(status)) {
        expect(known.has(target), `${status} -> ${target}`).toBe(true);
      }
    }
  });
});
