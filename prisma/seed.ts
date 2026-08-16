/**
 * Development seed.
 *
 * Idempotent: every write is an upsert keyed on a natural or deterministic
 * identifier, so `pnpm db:seed` can be run repeatedly against a database that
 * already has data. That matters more than it sounds — a seed that demands a
 * clean database stops being run, and then diverges from the schema.
 *
 * Deterministic ids are used for rows that have no natural unique key (fees,
 * document requirements). They are stable strings rather than random UUIDs so a
 * second run updates the same row instead of inserting a duplicate.
 */

import 'dotenv/config';
import { hash as argon2Hash } from '@node-rs/argon2';
import { PrismaClient } from '../libs/database/src/generated/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PERMISSIONS, ROLE_DEFINITIONS, parsePermission } from '../libs/permissions/src/index';
import { SEED_APPROVAL_MATRIX, SEED_PRODUCTS } from './seed-data/products';

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

/**
 * A fixed development password for every seeded staff account.
 *
 * Safe only because seeding refuses to run against production (see `main`).
 * Argon2 parameters are the development ones; hashing eleven accounts at
 * production cost would make seeding noticeably slow for no benefit.
 */
const DEV_PASSWORD = 'Advance-LOS-Dev-2026';

function log(section: string, message: string): void {
  console.log(`  [${section}] ${message}`);
}

// -----------------------------------------------------------------------------

async function seedPermissions(): Promise<void> {
  for (const code of Object.values(PERMISSIONS)) {
    const { resource, action } = parsePermission(code);
    await prisma.permission.upsert({
      where: { code },
      create: { code, resource, action, description: `${action} on ${resource}` },
      update: { resource, action },
    });
  }
  log('permissions', `${Object.values(PERMISSIONS).length} permissions`);
}

async function seedRoles(): Promise<void> {
  let administered = 0;

  for (const definition of ROLE_DEFINITIONS) {
    const role = await prisma.role.upsert({
      where: { code: definition.code },
      create: {
        code: definition.code,
        name: definition.name,
        description: definition.description,
        isSystem: definition.isSystem,
      },
      update: { name: definition.name, description: definition.description },
    });

    /**
     * Leave a role alone once somebody has administered it.
     *
     * The grant set below is the *initial* one. Administrators can change which
     * roles hold which permissions through the admin portal — that is the point
     * of `role.manage` — and each such change is an approved, audited
     * `AdminChangeRequest`. Re-asserting the defaults over the top would revoke
     * a deliberate grant on the next `pnpm setup`, silently, and the audit trail
     * would show the change being made and nothing showing it being undone.
     *
     * This is the same mistake the product seed made with `status: 'ACTIVE'`,
     * which forced retired versions back into force on re-seed. Seeding
     * establishes a starting point; it does not get to overrule what has
     * happened since.
     */
    const wasAdministered = await prisma.adminChangeRequest.findFirst({
      where: { entity: 'ROLE', targetId: role.id, status: 'APPLIED' },
      select: { id: true },
    });

    if (wasAdministered) {
      administered += 1;
      continue;
    }

    // Replace the grant set wholesale: a permission removed from the catalogue
    // must be revoked, not merely left in place.
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });

    const permissions = await prisma.permission.findMany({
      where: { code: { in: [...definition.permissions] } },
      select: { id: true },
    });

    await prisma.rolePermission.createMany({
      data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
      skipDuplicates: true,
    });
  }

  log(
    'roles',
    `${ROLE_DEFINITIONS.length} roles with their permission grants` +
      (administered > 0 ? ` (${administered} left as administered)` : ''),
  );
}

const BRANCHES = [
  { code: 'HO', name: 'Head Office', city: 'Makati', province: 'Metro Manila', parent: null },
  { code: 'MKT-01', name: 'Makati Branch', city: 'Makati', province: 'Metro Manila', parent: 'HO' },
  { code: 'QC-01', name: 'Quezon City Branch', city: 'Quezon City', province: 'Metro Manila', parent: 'HO' },
  { code: 'CEB-01', name: 'Cebu Branch', city: 'Cebu City', province: 'Cebu', parent: 'HO' },
];

async function seedBranches(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();

  for (const branch of BRANCHES) {
    const parentBranchId = branch.parent ? (ids.get(branch.parent) ?? null) : null;
    const record = await prisma.branch.upsert({
      where: { code: branch.code },
      create: {
        code: branch.code,
        name: branch.name,
        city: branch.city,
        province: branch.province,
        countryCode: 'PH',
        parentBranchId,
      },
      update: { name: branch.name, parentBranchId },
    });
    ids.set(branch.code, record.id);
  }

  log('branches', `${BRANCHES.length} branches`);
  return ids;
}

const STAFF = [
  { employeeNo: 'EMP-0001', email: 'admin@advance-los.local', firstName: 'Amara', lastName: 'Santos', role: 'ADMIN', branch: 'HO' },
  { employeeNo: 'EMP-0002', email: 'branch.manager@advance-los.local', firstName: 'Benito', lastName: 'Cruz', role: 'BRANCH_MANAGER', branch: 'MKT-01' },
  { employeeNo: 'EMP-0003', email: 'loan.officer@advance-los.local', firstName: 'Carmela', lastName: 'Reyes', role: 'LOAN_OFFICER', branch: 'MKT-01' },
  { employeeNo: 'EMP-0004', email: 'credit.analyst@advance-los.local', firstName: 'Dario', lastName: 'Mendoza', role: 'CREDIT_ANALYST', branch: 'MKT-01' },
  { employeeNo: 'EMP-0005', email: 'credit.manager@advance-los.local', firstName: 'Elena', lastName: 'Villanueva', role: 'CREDIT_MANAGER', branch: 'HO' },
  { employeeNo: 'EMP-0006', email: 'committee@advance-los.local', firstName: 'Fidel', lastName: 'Aquino', role: 'CREDIT_COMMITTEE', branch: 'HO' },
  { employeeNo: 'EMP-0007', email: 'risk.officer@advance-los.local', firstName: 'Grace', lastName: 'Lim', role: 'RISK_OFFICER', branch: 'HO' },
  { employeeNo: 'EMP-0008', email: 'compliance@advance-los.local', firstName: 'Hector', lastName: 'Bautista', role: 'COMPLIANCE_OFFICER', branch: 'HO' },
  { employeeNo: 'EMP-0009', email: 'collections@advance-los.local', firstName: 'Isabel', lastName: 'Ocampo', role: 'COLLECTIONS_OFFICER', branch: 'QC-01' },
  { employeeNo: 'EMP-0010', email: 'finance@advance-los.local', firstName: 'Joaquin', lastName: 'Ramos', role: 'FINANCE_OFFICER', branch: 'HO' },
  { employeeNo: 'EMP-0011', email: 'auditor@advance-los.local', firstName: 'Katrina', lastName: 'Del Rosario', role: 'AUDITOR', branch: 'HO' },
];

async function seedStaff(branchIds: Map<string, string>): Promise<Map<string, string>> {
  const passwordHash = await argon2Hash(DEV_PASSWORD, {
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  const staffIds = new Map<string, string>();

  for (const person of STAFF) {
    const staff = await prisma.staffUser.upsert({
      where: { employeeNo: person.employeeNo },
      create: {
        employeeNo: person.employeeNo,
        email: person.email,
        firstName: person.firstName,
        lastName: person.lastName,
        status: 'ACTIVE',
        passwordHash,
        passwordUpdatedAt: new Date(),
        branchId: branchIds.get(person.branch) ?? null,
      },
      update: {
        email: person.email,
        status: 'ACTIVE',
        branchId: branchIds.get(person.branch) ?? null,
      },
    });

    staffIds.set(person.role, staff.id);

    const role = await prisma.role.findUnique({ where: { code: person.role } });
    if (role) {
      await prisma.staffRoleAssignment.upsert({
        where: {
          staffId_roleId_scopeBranchId: {
            staffId: staff.id,
            roleId: role.id,
            scopeBranchId: null as unknown as string,
          },
        },
        create: { staffId: staff.id, roleId: role.id },
        update: {},
      }).catch(async () => {
        // The unique index treats NULL scope as distinct under Postgres
        // semantics, so a plain upsert on a null component is unreliable.
        // Fall back to an explicit existence check.
        const existing = await prisma.staffRoleAssignment.findFirst({
          where: { staffId: staff.id, roleId: role.id, scopeBranchId: null },
        });
        if (!existing) {
          await prisma.staffRoleAssignment.create({
            data: { staffId: staff.id, roleId: role.id },
          });
        }
      });
    }
  }

  log('staff', `${STAFF.length} staff accounts (password: ${DEV_PASSWORD})`);
  return staffIds;
}

async function seedProducts(): Promise<void> {
  for (const product of SEED_PRODUCTS) {
    const record = await prisma.loanProduct.upsert({
      where: { code: product.code },
      create: {
        code: product.code,
        name: product.name,
        category: product.category,
        description: product.description,
        sortOrder: product.sortOrder,
        isActive: true,
      },
      update: { name: product.name, description: product.description, isActive: true },
    });

    const v = product.version;
    const version = await prisma.loanProductVersion.upsert({
      where: { productId_versionNumber: { productId: record.id, versionNumber: 1 } },
      create: {
        productId: record.id,
        versionNumber: 1,
        status: 'ACTIVE',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        currency: v.currency,
        minAmount: v.minAmount,
        maxAmount: v.maxAmount,
        amountStep: v.amountStep,
        minTermMonths: v.minTermMonths,
        maxTermMonths: v.maxTermMonths,
        allowedTermMonths: v.allowedTermMonths,
        interestMethod: v.interestMethod,
        repaymentFrequency: v.repaymentFrequency,
        baseAnnualRate: v.baseAnnualRate,
        minAnnualRate: v.minAnnualRate ?? null,
        maxAnnualRate: v.maxAnnualRate ?? null,
        riskPricingAdjustments: v.riskPricingAdjustments,
        minAge: v.minAge,
        maxAgeAtMaturity: v.maxAgeAtMaturity,
        minMonthlyGrossIncome: v.minMonthlyGrossIncome,
        minEmploymentMonths: v.minEmploymentMonths,
        minBusinessYears: v.minBusinessYears ?? null,
        maxDebtToIncomeRatio: v.maxDebtToIncomeRatio,
        maxLoanToValueRatio: v.maxLoanToValueRatio ?? null,
        minCreditScore: v.minCreditScore ?? null,
        requiresCollateral: v.requiresCollateral,
        requiresGuarantor: v.requiresGuarantor,
        allowsCoBorrower: v.allowsCoBorrower,
        maxCoBorrowers: v.maxCoBorrowers,
        allowsTrancheDisbursement: v.allowsTrancheDisbursement,
        disburseToDealer: v.disburseToDealer,
        firstPaymentOffsetDays: v.firstPaymentOffsetDays,
        gracePeriodDays: v.gracePeriodDays,
        latePenaltyRate: v.latePenaltyRate ?? null,
        latePenaltyGraceDays: v.latePenaltyGraceDays,
        prepaymentPenaltyRate: v.prepaymentPenaltyRate ?? null,
        changeReason: v.changeReason,
        approvedAt: new Date('2026-01-01T00:00:00Z'),
      },
      // Deliberately empty. Seeding establishes the *initial* catalogue; it does
      // not re-assert it over one that has since been administered. Forcing
      // status back to ACTIVE here resurrected versions that had been retired
      // by a publish, leaving two active versions of the same product — which
      // only escaped notice because the older one had already lapsed.
      update: {},
    });

    for (const fee of product.fees) {
      const id = `seed-fee-${product.code}-${fee.key}`.toLowerCase();
      await prisma.productFee.upsert({
        where: { id },
        create: {
          id,
          productVersionId: version.id,
          type: fee.type as never,
          name: fee.name,
          calculation: fee.calculation as never,
          timing: fee.timing as never,
          amount: fee.amount ?? null,
          rate: fee.rate ?? null,
          minAmount: fee.minAmount ?? null,
          maxAmount: fee.maxAmount ?? null,
          isOptional: fee.isOptional ?? false,
          sortOrder: fee.sortOrder,
        },
        update: { name: fee.name, amount: fee.amount ?? null, rate: fee.rate ?? null },
      });
    }

    for (const requirement of product.documents) {
      const id = `seed-doc-${product.code}-${requirement.key}`.toLowerCase();
      await prisma.productDocumentRequirement.upsert({
        where: { id },
        create: {
          id,
          productVersionId: version.id,
          documentType: requirement.documentType as never,
          name: requirement.name,
          description: requirement.description ?? null,
          isMandatory: requirement.isMandatory,
          appliesToPartyRole: (requirement.appliesToPartyRole ?? null) as never,
          conditionExpression: requirement.conditionExpression ?? undefined,
          maxAgeDays: requirement.maxAgeDays ?? null,
          minCount: requirement.minCount ?? 1,
          sortOrder: requirement.sortOrder,
        },
        update: { name: requirement.name, isMandatory: requirement.isMandatory },
      });
    }

    for (const rule of product.rules) {
      await prisma.productEligibilityRule.upsert({
        where: { productVersionId_code: { productVersionId: version.id, code: rule.code } },
        create: {
          productVersionId: version.id,
          code: rule.code,
          name: rule.name,
          description: rule.description ?? null,
          expression: rule.expression as never,
          effect: rule.effect,
          failureMessage: rule.failureMessage,
          priority: rule.priority,
          isActive: true,
        },
        update: {
          expression: rule.expression as never,
          effect: rule.effect,
          failureMessage: rule.failureMessage,
          priority: rule.priority,
        },
      });
    }

    log(
      'products',
      `${product.code.padEnd(7)} ${product.name.padEnd(18)} ` +
        `${product.fees.length} fees, ${product.documents.length} documents, ${product.rules.length} rules`,
    );
  }
}

async function seedApprovalMatrix(): Promise<void> {
  for (const tier of SEED_APPROVAL_MATRIX) {
    await prisma.approvalMatrix.upsert({
      where: { code: tier.code },
      create: {
        code: tier.code,
        name: tier.name,
        minAmount: tier.minAmount,
        maxAmount: tier.maxAmount,
        currency: tier.currency,
        requiredRoleCode: tier.requiredRoleCode,
        stepNumber: tier.stepNumber,
        requiredApprovals: tier.requiredApprovals,
        allowsSelfApproval: tier.allowsSelfApproval,
        escalationHours: tier.escalationHours,
        escalationRoleCode: tier.escalationRoleCode,
        isActive: true,
      },
      update: { name: tier.name, isActive: true },
    });
  }
  log('approvals', `${SEED_APPROVAL_MATRIX.length} authority tiers`);
}

const NOTIFICATION_TEMPLATES = [
  { code: 'APPLICATION_SUBMITTED', channel: 'EMAIL', subject: 'We have received your application', body: 'Hello {{customerName}},\n\nWe have received application {{applicationNumber}} and will be in touch shortly.', variables: ['customerName', 'applicationNumber'] },
  { code: 'DOCUMENT_REQUIRED', channel: 'EMAIL', subject: 'Action needed on your application', body: 'Hello {{customerName}},\n\nWe still need the following for {{applicationNumber}}: {{documentList}}.', variables: ['customerName', 'applicationNumber', 'documentList'] },
  { code: 'APPLICATION_APPROVED', channel: 'EMAIL', subject: 'Your loan has been approved', body: 'Hello {{customerName}},\n\nApplication {{applicationNumber}} has been approved for {{approvedAmount}} over {{termMonths}} months.', variables: ['customerName', 'applicationNumber', 'approvedAmount', 'termMonths'] },
  { code: 'APPLICATION_REJECTED', channel: 'EMAIL', subject: 'About your loan application', body: 'Hello {{customerName}},\n\nWe were unable to approve application {{applicationNumber}}. Reason: {{reason}}.', variables: ['customerName', 'applicationNumber', 'reason'] },
  { code: 'PAYMENT_DUE', channel: 'SMS', subject: null, body: 'Reminder: {{amount}} is due on {{dueDate}} for loan {{loanNumber}}.', variables: ['amount', 'dueDate', 'loanNumber'] },
  { code: 'PAYMENT_RECEIVED', channel: 'SMS', subject: null, body: 'Thank you. We received {{amount}} for loan {{loanNumber}}.', variables: ['amount', 'loanNumber'] },
  { code: 'PAYMENT_OVERDUE', channel: 'SMS', subject: null, body: 'Loan {{loanNumber}} is {{daysOverdue}} days overdue. Amount due: {{amount}}.', variables: ['loanNumber', 'daysOverdue', 'amount'] },
  { code: 'LOAN_DISBURSED', channel: 'EMAIL', subject: 'Your funds have been released', body: 'Hello {{customerName}},\n\n{{amount}} has been released for loan {{loanNumber}}.', variables: ['customerName', 'amount', 'loanNumber'] },
];

async function seedNotificationTemplates(): Promise<void> {
  for (const template of NOTIFICATION_TEMPLATES) {
    await prisma.notificationTemplate.upsert({
      where: {
        code_channel_locale_version: {
          code: template.code,
          channel: template.channel as never,
          locale: 'en-PH',
          version: 1,
        },
      },
      create: {
        code: template.code,
        channel: template.channel as never,
        locale: 'en-PH',
        version: 1,
        subject: template.subject,
        body: template.body,
        variables: template.variables,
        isActive: true,
      },
      update: { body: template.body, variables: template.variables, isActive: true },
    });
  }
  log('notifications', `${NOTIFICATION_TEMPLATES.length} templates`);
}

// -----------------------------------------------------------------------------

/**
 * Gives existing customers portal access.
 *
 * Customers are created through the application, not seeded, so this grants a
 * development password to any that lack one rather than inventing people. It
 * touches only rows with no `passwordHash`, so a customer who has set their own
 * is never overwritten — including on a re-seed.
 */
async function seedCustomerPortalAccess(): Promise<number> {
  const withoutPassword = await prisma.customer.findMany({
    where: { passwordHash: null },
    select: { id: true },
  });

  if (withoutPassword.length === 0) return 0;

  const passwordHash = await argon2Hash(DEV_PASSWORD, {
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  await prisma.customer.updateMany({
    where: { id: { in: withoutPassword.map((customer) => customer.id) } },
    // Verified as well: an unverified account cannot sign in, and a development
    // fixture that cannot sign in is not a fixture.
    data: { passwordHash, emailVerifiedAt: new Date(), status: 'ACTIVE' },
  });

  return withoutPassword.length;
}

async function main(): Promise<void> {
  // Seeding writes fixed credentials and demonstration data. Running it against
  // production would create real accounts with a published password.
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('Refusing to seed with NODE_ENV=production.');
  }

  console.log('\nSeeding Advance LOS development data\n');

  await seedPermissions();
  await seedRoles();
  const branchIds = await seedBranches();
  await seedStaff(branchIds);
  await seedProducts();
  await seedApprovalMatrix();
  await seedNotificationTemplates();
  const portalAccounts = await seedCustomerPortalAccess();

  console.log('\nSeed complete.\n');
  console.log(`  Staff sign-in password for every account: ${DEV_PASSWORD}`);
  console.log('  e.g. credit.manager@advance-los.local');
  console.log(`  Portal access granted to ${portalAccounts} customer(s), same password.\n`);
}

main()
  .catch((error: unknown) => {
    console.error('\nSeed failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
