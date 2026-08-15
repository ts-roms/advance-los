import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApiErrorCode, ApplicationStatus } from '@los/shared';
import { canApproveApplication, type AuthSubject } from '@los/permissions';
import { assertTransition } from '@los/loan-applications';
// Same documented debt as AssessmentService: the approval write spans request,
// action, application and history in one transaction.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';

/**
 * Maker-checker approval actions.
 *
 * The authorisation here is deliberately layered:
 *
 *   1. The route guard already required `approval.act` — the capability.
 *   2. This service resolves the actor's *authority limit* from the approval
 *      matrix via their roles, and applies the ABAC rules: not the creator, not
 *      the assessor, not twice, not beyond the limit.
 *
 * Every deny reason is distinct in the audit trail, because "who tried to
 * approve what they should not have" is a question compliance actually asks.
 */
@Injectable()
export class ApprovalService {
  constructor(private readonly prisma: PrismaService) {}

  async act(
    applicationId: string,
    subject: AuthSubject,
    input: {
      decision: 'APPROVE' | 'REJECT';
      comment?: string | null;
      ipAddress?: string | null;
      correlationId?: string | null;
    },
  ) {
    const request = await this.prisma.approvalRequest.findFirst({
      where: { applicationId, status: 'PENDING' },
      orderBy: { stepNumber: 'asc' },
      include: { application: true, actions: true },
    });

    if (!request) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'No approval is pending on this application.',
      });
    }

    const application = request.application;

    // --- Who created and who assessed the file --------------------------------
    const openingEntry = await this.prisma.applicationStatusHistory.findFirst({
      where: { applicationId, toStatus: 'DRAFT' },
      orderBy: { occurredAt: 'asc' },
      select: { actorStaffId: true },
    });

    const latestAssessment = await this.prisma.creditAssessment.findFirst({
      where: { applicationId },
      orderBy: { sequenceNumber: 'desc' },
      select: { calculatedBy: true },
    });

    // --- The actor's authority limit, from the matrix through their roles ------
    // Null means no matrix row names any role the actor holds; the ABAC check
    // fails closed on that, because an unknown limit is not an unlimited one.
    const tiers = await this.prisma.approvalMatrix.findMany({
      where: { isActive: true, requiredRoleCode: { in: [...subject.roleCodes] } },
      select: { maxAmount: true },
    });

    let authorityLimit: string | null = null;
    if (tiers.length > 0) {
      // An open-ended tier (maxAmount null) means unbounded authority.
      authorityLimit = tiers.some((tier) => tier.maxAmount === null)
        ? '999999999999.9999'
        : tiers
            .map((tier) => String(tier.maxAmount))
            .sort((a, b) => Number(b) - Number(a))[0] ?? null;
    }

    const decision = canApproveApplication(subject, {
      branchId: application.branchId,
      createdByStaffId: openingEntry?.actorStaffId ?? null,
      assessedByStaffId: latestAssessment?.calculatedBy ?? null,
      priorApproverStaffIds: request.actions
        .filter((action) => action.type === 'APPROVE')
        .map((action) => action.staffId),
      amount: String(request.amountAtRequest),
      currency: request.currency,
      authorityLimit,
    });

    if (!decision.allowed) {
      throw new ForbiddenException({
        code:
          decision.reason === 'SELF_APPROVAL' || decision.reason === 'ALREADY_ACTED'
            ? ApiErrorCode.SELF_APPROVAL_FORBIDDEN
            : ApiErrorCode.INSUFFICIENT_APPROVAL_AUTHORITY,
        message: decision.message,
      });
    }

    const actorRole = subject.roleCodes[0] ?? 'UNKNOWN';
    const now = new Date();

    return this.prisma.transaction(async (tx) => {
      await tx.approvalAction.create({
        data: {
          approvalRequestId: request.id,
          staffId: subject.staffId,
          type: input.decision,
          actorRoleCode: actorRole,
          comment: input.comment ?? null,
          ipAddress: input.ipAddress ?? null,
        },
      });

      if (input.decision === 'REJECT') {
        await tx.approvalRequest.update({
          where: { id: request.id },
          data: { status: 'REJECTED', completedAt: now },
        });

        assertTransition(application.status as ApplicationStatus, ApplicationStatus.REJECTED);
        await tx.loanApplication.update({
          where: { id: applicationId },
          data: {
            status: 'REJECTED',
            decidedAt: now,
            rejectionReason: input.comment ?? 'Rejected at approval.',
            rejectionReasonCode: 'APPROVER_REJECTED',
          },
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId,
            fromStatus: application.status as never,
            toStatus: 'REJECTED',
            actorStaffId: subject.staffId,
            reason: input.comment ?? 'Rejected at approval.',
            correlationId: input.correlationId ?? null,
          },
        });

        return { applicationId, status: 'REJECTED' as const, approvalsReceived: request.receivedApprovals };
      }

      const received = request.receivedApprovals + 1;
      const complete = received >= request.requiredApprovals;

      await tx.approvalRequest.update({
        where: { id: request.id },
        data: {
          receivedApprovals: received,
          ...(complete && { status: 'APPROVED', completedAt: now }),
        },
      });

      if (!complete) {
        // Committee tiers need more signatures; the application stays put.
        return {
          applicationId,
          status: application.status as ApplicationStatus,
          approvalsReceived: received,
          approvalsRequired: request.requiredApprovals,
        };
      }

      assertTransition(application.status as ApplicationStatus, ApplicationStatus.APPROVED);

      // The approved terms are fixed at this moment, from the requested terms
      // the decision was made on. An approver amending terms is a different
      // action (amendedAmount on the action row) and re-enters assessment.
      await tx.loanApplication.update({
        where: { id: applicationId },
        data: {
          status: 'APPROVED',
          decidedAt: now,
          approvedAmount: request.amountAtRequest,
          approvedTermMonths: application.requestedTermMonths,
          // Offers do not stand open indefinitely; the expiry drives the
          // EXPIRED transition later.
          offerExpiresAt: new Date(now.getTime() + 14 * 86_400_000),
        },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId,
          fromStatus: application.status as never,
          toStatus: 'APPROVED',
          actorStaffId: subject.staffId,
          reason: `Approved by ${actorRole} under ${request.matrixCode ?? 'matrix'}.`,
          correlationId: input.correlationId ?? null,
        },
      });

      return { applicationId, status: 'APPROVED' as const, approvalsReceived: received };
    });
  }

  /** The pending approval on an application, for the queue view. */
  async pendingFor(applicationId: string) {
    const request = await this.prisma.approvalRequest.findFirst({
      where: { applicationId, status: 'PENDING' },
      include: { actions: { orderBy: { actedAt: 'asc' } } },
    });

    if (!request) return null;

    return {
      id: request.id,
      stepNumber: request.stepNumber,
      requiredRoleCode: request.requiredRoleCode,
      matrixCode: request.matrixCode,
      requiredApprovals: request.requiredApprovals,
      receivedApprovals: request.receivedApprovals,
      amount: String(request.amountAtRequest),
      currency: request.currency,
      dueAt: request.dueAt?.toISOString() ?? null,
      actions: request.actions.map((action) => ({
        type: action.type,
        actorRoleCode: action.actorRoleCode,
        actedAt: action.actedAt.toISOString(),
      })),
    };
  }
}
