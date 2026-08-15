import { describe, expect, it } from 'vitest';
import * as Shared from '@los/shared';
import * as Db from '../generated/enums';

/**
 * Runtime counterpart to the compile-time assertions in `enum-parity.ts`.
 *
 * The type-level check proves the two *unions* are mutually assignable. It
 * cannot see a case where the shared object is missing a key that the type
 * union still covers — for instance if someone hand-wrote the union rather than
 * deriving it from the const object. This compares the actual runtime values,
 * which is what the application dispatches on.
 *
 * Between the two, a divergence fails either `nx typecheck` or `nx test`.
 */

function values(record: Record<string, string>): string[] {
  return Object.values(record).sort();
}

const PAIRS: [name: string, shared: Record<string, string>, db: Record<string, string>][] = [
  ['ApplicationStatus', Shared.ApplicationStatus, Db.ApplicationStatus],
  ['ApplicationPartyRole', Shared.ApplicationPartyRole, Db.ApplicationPartyRole],
  ['LoanProductCategory', Shared.LoanProductCategory, Db.LoanProductCategory],
  ['InterestMethod', Shared.InterestMethod, Db.InterestMethod],
  ['RepaymentFrequency', Shared.RepaymentFrequency, Db.RepaymentFrequency],
  ['ProductVersionStatus', Shared.ProductVersionStatus, Db.ProductVersionStatus],
  ['DecisionOutcome', Shared.DecisionOutcome, Db.DecisionOutcome],
  ['RiskGrade', Shared.RiskGrade, Db.RiskGrade],
  ['KycStatus', Shared.KycStatus, Db.KycStatus],
  ['DocumentStatus', Shared.DocumentStatus, Db.DocumentStatus],
  ['ApprovalRequestStatus', Shared.ApprovalRequestStatus, Db.ApprovalRequestStatus],
  ['ApprovalActionType', Shared.ApprovalActionType, Db.ApprovalActionType],
];

describe('shared and database enums agree at runtime', () => {
  it.each(PAIRS)('%s', (_name, shared, db) => {
    expect(values(shared)).toEqual(values(db));
  });

  it('keys each shared enum by its own value, so lookups round-trip', () => {
    // `STATUS.APPROVED === 'APPROVED'` must hold; a mismatched key would make a
    // database value fail to look up its presentation metadata.
    for (const [, shared] of PAIRS) {
      for (const [key, value] of Object.entries(shared)) {
        expect(key).toBe(value);
      }
    }
  });
});

describe('presentation metadata covers every status', () => {
  it('has an entry for every application status', () => {
    // A status without presentation renders as a blank badge in all three
    // portals. The Record type enforces this at compile time; this asserts it
    // at runtime too, in case the map is ever built dynamically.
    for (const status of Object.values(Shared.ApplicationStatus)) {
      const presentation = Shared.APPLICATION_STATUS_PRESENTATION[status];
      expect(presentation, `missing presentation for ${status}`).toBeDefined();
      expect(presentation.label.length).toBeGreaterThan(0);
      expect(presentation.description.length).toBeGreaterThan(0);
    }
  });

  it('has an entry for every KYC and document status', () => {
    for (const status of Object.values(Shared.KycStatus)) {
      expect(Shared.KYC_STATUS_PRESENTATION[status]).toBeDefined();
    }
    for (const status of Object.values(Shared.DocumentStatus)) {
      expect(Shared.DOCUMENT_STATUS_PRESENTATION[status]).toBeDefined();
    }
  });

  it('lists only real statuses in the staff work queue', () => {
    // These mirror the `loan_application_open_queue` partial index. If they
    // drift, the queue view silently stops using that index.
    for (const status of Shared.OPEN_QUEUE_STATUSES) {
      expect(Object.values(Db.ApplicationStatus)).toContain(status);
    }
  });
});
