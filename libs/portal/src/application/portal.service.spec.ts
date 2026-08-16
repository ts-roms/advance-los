import { describe, expect, it, vi } from 'vitest';
import { PortalService } from './portal.service';

/**
 * These tests exist for one reason: to prove every portal read is scoped to the
 * signed-in borrower *in its query*, not by a check afterwards.
 *
 * That property is invisible to a type checker and easy to remove by accident —
 * "this findFirst can be a findUnique, it's faster" silently turns a scoped read
 * into an unscoped one, and nothing else in the suite would notice. So the
 * queries themselves are the thing under test.
 */

const CUSTOMER = 'cus-1';
const OTHER = 'cus-2';

/** Records the arguments every Prisma call receives, and returns nothing. */
function recordingPrisma() {
  const calls: { model: string; method: string; args: Record<string, unknown> }[] = [];

  const model = (name: string) => ({
    findMany: vi.fn((args: Record<string, unknown>) => {
      calls.push({ model: name, method: 'findMany', args });
      return Promise.resolve([]);
    }),
    findFirst: vi.fn((args: Record<string, unknown>) => {
      calls.push({ model: name, method: 'findFirst', args });
      return Promise.resolve(null);
    }),
  });

  return {
    calls,
    client: {
      loanApplication: model('loanApplication'),
      loanAccount: model('loanAccount'),
    },
  };
}

function subject() {
  const prisma = recordingPrisma();
  const booking = { acceptOffer: vi.fn(() => Promise.resolve({ id: 'contract-1' })) };
  const service = new PortalService(prisma.client as never, booking as never);
  return { service, prisma, booking };
}

/** Finds `customerId` anywhere in a nested `where`, at any depth. */
function scopedTo(where: unknown, customerId: string): boolean {
  if (where === null || typeof where !== 'object') return false;

  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (key === 'customerId' && value === customerId) return true;
    if (scopedTo(value, customerId)) return true;
  }

  return false;
}

describe('portal reads are scoped to the signed-in borrower', () => {
  it('scopes the application list', async () => {
    const { service, prisma } = subject();
    await service.applications(CUSTOMER);

    const call = prisma.calls.at(-1);
    expect(call?.model).toBe('loanApplication');
    expect(scopedTo(call?.args['where'], CUSTOMER)).toBe(true);
  });

  it('scopes a single application, so an id alone cannot fetch it', async () => {
    const { service, prisma } = subject();
    await service.application(CUSTOMER, 'app-1').catch(() => undefined);

    const call = prisma.calls.at(-1);
    // findFirst with a scoped where, never findUnique on the id: a findUnique
    // would return the row and leave the ownership check to code that can be
    // forgotten.
    expect(call?.method).toBe('findFirst');
    expect(scopedTo(call?.args['where'], CUSTOMER)).toBe(true);
    expect(scopedTo(call?.args['where'], OTHER)).toBe(false);
  });

  it('scopes the loan list', async () => {
    const { service, prisma } = subject();
    await service.loans(CUSTOMER);

    const call = prisma.calls.at(-1);
    expect(call?.model).toBe('loanAccount');
    expect(scopedTo(call?.args['where'], CUSTOMER)).toBe(true);
  });

  it('scopes a single loan', async () => {
    const { service, prisma } = subject();
    await service.loan(CUSTOMER, 'loan-1').catch(() => undefined);

    const call = prisma.calls.at(-1);
    expect(call?.method).toBe('findFirst');
    expect(scopedTo(call?.args['where'], CUSTOMER)).toBe(true);
  });

  it('proves ownership before accepting an offer', async () => {
    const { service, prisma, booking } = subject();

    // The stub returns null, so the application is not the borrower's.
    await expect(service.acceptOffer(CUSTOMER, 'someone-elses-app')).rejects.toThrow();

    const call = prisma.calls.at(-1);
    expect(scopedTo(call?.args['where'], CUSTOMER)).toBe(true);
    // The critical assertion: booking was never reached. Checking ownership
    // *after* calling the shared booking service would already have issued a
    // contract on someone else's application.
    expect(booking.acceptOffer).not.toHaveBeenCalled();
  });
});

describe('a record belonging to someone else', () => {
  it('is reported as not found rather than forbidden', async () => {
    // "Forbidden" confirms the record exists, which turns an id into a way to
    // count the loan book.
    const { service } = subject();

    await expect(service.loan(CUSTOMER, 'loan-1')).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.application(CUSTOMER, 'app-1')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('says nothing about what was looked for', async () => {
    const { service } = subject();

    await expect(service.loan(CUSTOMER, 'loan-1')).rejects.toMatchObject({
      response: { message: 'Not found.' },
    });
  });
});
