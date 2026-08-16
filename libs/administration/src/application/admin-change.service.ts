import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiErrorCode,
  AdminChangeEntity,
  AdminChangeOperation,
  AdminChangeStatus,
  ADMIN_CHANGE_ENTITY_LABEL,
} from '@los/shared';
import { AuditService } from '@los/audit';
// Applying a change is a write across the target entity, the change request and
// the audit log in one transaction — the same documented debt as the other
// write-heavy services, and for the same reason: the three must commit
// together or the audit trail describes something that did not happen.
// eslint-disable-next-line no-restricted-imports
import { PrismaService, type PrismaTransactionClient } from '@los/database';
import {
  baselineDrift,
  createsBranchCycle,
  describeTarget,
  diffProposal,
  mergeOverBaseline,
  segregationWarnings,
  validateProposal,
  type AdminProposal,
  type ApprovalMatrixProposal,
  type BranchProposal,
  type NotificationTemplateProposal,
  type RoleProposal,
  type StaffUserProposal,
} from '../domain/administered-entities';

export interface RaiseChangeInput {
  entity: AdminChangeEntity;
  operation: AdminChangeOperation;
  targetId?: string | null;
  proposed: unknown;
  changeReason: string;
}

export interface ActorContext {
  staffId: string;
  roles: readonly string[];
  ipAddress?: string | null;
  userAgent?: string | null;
  sessionId?: string | null;
  correlationId?: string | null;
}

export interface ChangeListFilters {
  status?: string;
  entity?: string;
  mine?: boolean;
  page?: number;
  pageSize?: number;
}

/**
 * The administrative maker-checker.
 *
 * Nothing in this service writes to a configuration table on the strength of one
 * person's request. A change is raised, frozen, and applied by somebody else —
 * the same shape as publishing a product version, for the same reason: these are
 * the settings that decide who may approve a loan and who may release its funds.
 *
 * Three controls do the work, and each exists because the one before it is not
 * enough on its own:
 *
 * 1. **A distinct approve permission.** `admin_change.approve` is held by Risk
 *    and Compliance and by nobody who holds `role.manage`. Checking against the
 *    permission that raised the request would let the account that can grant
 *    `disbursement.release` also bless the grant.
 * 2. **Refusal by name.** Even holding both, the author cannot approve their own
 *    request. Maker-checker is about the act, not only the capability — the same
 *    rule `ProductAdminService.publish` applies.
 * 3. **A baseline check at apply time.** The approver read a diff against the
 *    world as it stood when the request was raised. If the target has moved
 *    since, that diff is no longer what would happen, so the request is refused
 *    rather than applied over the top of whatever changed.
 */
@Injectable()
export class AdminChangeService {
  private readonly logger = new Logger(AdminChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Raising and editing
  // ---------------------------------------------------------------------------

  async raise(input: RaiseChangeInput, actor: ActorContext) {
    const creating = input.operation === AdminChangeOperation.CREATE;

    if (!creating && !input.targetId) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'An update needs the record it applies to.',
      });
    }

    // The baseline is read before validating, not after: an update's
    // unspecified fields are filled from it, so that a caller sending only the
    // field they meant to change does not silently clear the rest.
    const baseline = creating
      ? null
      : await this.captureBaseline(input.entity, input.targetId as string);

    if (!creating && baseline === null) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: `That ${ADMIN_CHANGE_ENTITY_LABEL[input.entity].toLowerCase()} no longer exists.`,
      });
    }

    const validation = validateProposal(
      input.entity,
      input.operation,
      mergeIfObject(input.entity, baseline, input.proposed),
    );

    if (!validation.ok) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'The proposed values are not valid.',
        errors: validation.issues,
      });
    }

    const proposal = validation.value;

    // One open request per record. Two pending changes to the same role invite
    // approving the older one after the newer and silently reverting it — and
    // the approver has no way to see that from the queue.
    const open = await this.prisma.adminChangeRequest.findFirst({
      where: {
        entity: input.entity,
        targetId: input.targetId ?? null,
        status: { in: [AdminChangeStatus.DRAFT, AdminChangeStatus.PENDING_APPROVAL] },
      },
    });

    if (open && !creating) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `${open.reference} is already open against this record. Decide it first.`,
      });
    }

    await this.assertProposalIsCoherent(input.entity, input.operation, input.targetId ?? null, proposal);

    const reference = await this.nextReference();

    const created = await this.prisma.adminChangeRequest.create({
      data: {
        reference,
        entity: input.entity,
        operation: input.operation,
        targetId: input.targetId ?? null,
        targetLabel: describeTarget(input.entity, proposal),
        status: AdminChangeStatus.DRAFT,
        proposed: proposal as never,
        baseline: (baseline ?? null) as never,
        changeReason: input.changeReason,
        requestedByStaffId: actor.staffId,
      },
    });

    this.logger.log(`${reference} raised by ${actor.staffId}: ${input.entity} ${input.operation}`);

    return this.get(created.id);
  }

  /** Edits a draft. Anything already submitted is refused. */
  async update(id: string, proposed: unknown, changeReason: string | undefined, actor: ActorContext) {
    const request = await this.requireRequest(id);

    if (request.status !== AdminChangeStatus.DRAFT) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `${request.reference} is ${humanise(request.status)} and can no longer be edited.`,
      });
    }

    if (request.requestedByStaffId !== actor.staffId) {
      // Not merely tidiness: a second administrator editing a draft and the
      // first submitting it produces a request nobody actually authored.
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Only the person who raised a change may edit it.',
      });
    }

    const entity = request.entity as AdminChangeEntity;
    const operation = request.operation as AdminChangeOperation;

    const validation = validateProposal(
      entity,
      operation,
      mergeIfObject(entity, request.baseline as Record<string, unknown> | null, proposed),
    );

    if (!validation.ok) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'The proposed values are not valid.',
        errors: validation.issues,
      });
    }

    await this.assertProposalIsCoherent(entity, operation, request.targetId, validation.value);

    await this.prisma.adminChangeRequest.update({
      where: { id },
      data: {
        proposed: validation.value as never,
        targetLabel: describeTarget(entity, validation.value),
        changeReason: changeReason ?? request.changeReason,
      },
    });

    return this.get(id);
  }

  /**
   * Freezes a draft for review.
   *
   * The step exists so the terms an approver reads are the terms they approve.
   * Without it a draft could be edited between the two.
   */
  async submit(id: string, actor: ActorContext) {
    const request = await this.requireRequest(id);

    if (request.status !== AdminChangeStatus.DRAFT) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `${request.reference} is ${humanise(request.status)}.`,
      });
    }

    if (request.requestedByStaffId !== actor.staffId) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Only the person who raised a change may submit it.',
      });
    }

    await this.prisma.adminChangeRequest.update({
      where: { id },
      data: { status: AdminChangeStatus.PENDING_APPROVAL, submittedAt: new Date() },
    });

    await this.audit.record({
      action: 'admin_change.submitted',
      entityType: 'AdminChangeRequest',
      entityId: id,
      actor: await this.auditActor(actor),
      after: { reference: request.reference, entity: request.entity, status: AdminChangeStatus.PENDING_APPROVAL },
      reason: request.changeReason,
      channel: 'STAFF_PORTAL',
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      sessionId: actor.sessionId,
      correlationId: actor.correlationId,
    });

    return this.get(id);
  }

  /** Retracts a request before it is decided. */
  async withdraw(id: string, actor: ActorContext) {
    const request = await this.requireRequest(id);

    if (
      request.status !== AdminChangeStatus.DRAFT &&
      request.status !== AdminChangeStatus.PENDING_APPROVAL
    ) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `${request.reference} is ${humanise(request.status)} and cannot be withdrawn.`,
      });
    }

    if (request.requestedByStaffId !== actor.staffId) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Only the person who raised a change may withdraw it.',
      });
    }

    await this.prisma.adminChangeRequest.update({
      where: { id },
      data: { status: AdminChangeStatus.WITHDRAWN, decidedAt: new Date() },
    });

    return this.get(id);
  }

  // ---------------------------------------------------------------------------
  // Deciding
  // ---------------------------------------------------------------------------

  async reject(id: string, note: string, actor: ActorContext) {
    const request = await this.requireRequest(id);

    this.assertDecidable(request, actor);

    await this.prisma.adminChangeRequest.update({
      where: { id },
      data: {
        status: AdminChangeStatus.REJECTED,
        decidedByStaffId: actor.staffId,
        decidedAt: new Date(),
        decisionNote: note,
      },
    });

    await this.audit.record({
      action: 'admin_change.rejected',
      entityType: 'AdminChangeRequest',
      entityId: id,
      actor: await this.auditActor(actor),
      before: { status: request.status },
      after: { status: AdminChangeStatus.REJECTED, decisionNote: note },
      reason: note,
      channel: 'STAFF_PORTAL',
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      sessionId: actor.sessionId,
      correlationId: actor.correlationId,
    });

    this.logger.log(`${request.reference} rejected by ${actor.staffId}`);

    return this.get(id);
  }

  /**
   * Approves and applies, in one transaction.
   *
   * Approval and effect are not separable here. A request marked approved whose
   * write failed is a configuration everybody believes is in force and is not —
   * which is exactly the state an audit is meant to make impossible.
   */
  async approve(id: string, note: string | undefined, actor: ActorContext) {
    const request = await this.requireRequest(id);

    this.assertDecidable(request, actor);

    const entity = request.entity as AdminChangeEntity;
    const operation = request.operation as AdminChangeOperation;

    // Re-validated at apply time, not only at draft time. The catalogue of
    // permissions and roles is compiled in, and a deployment between raising and
    // approving can remove a permission the request still wants to grant.
    const revalidation = validateProposal(entity, operation, request.proposed);
    if (!revalidation.ok) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message:
          'This request is no longer valid against the current configuration and cannot be applied.',
        errors: revalidation.issues,
      });
    }

    // The *validated* value is what gets written, not the stored JSON. The two
    // are equal in every ordinary case, and where they are not — a column added
    // to the whitelist since the request was raised — the validated one is the
    // only shape the apply step is written against.
    const proposal = revalidation.value;

    const now = new Date();

    // Resolved before the transaction opens. Looking the name up inside would
    // add a round trip to a transaction that already holds row locks on the
    // configuration everybody else is reading.
    const auditActor = await this.auditActor(actor);

    await this.prisma.transaction(async (tx) => {
      // Re-read inside the transaction. Two approvers clicking at once would
      // otherwise both pass the status check outside it and apply the change
      // twice — for a CREATE, that is two rows.
      const current = await tx.adminChangeRequest.findUnique({ where: { id } });
      if (!current || current.status !== AdminChangeStatus.PENDING_APPROVAL) {
        throw new ConflictException({
          code: ApiErrorCode.CONFLICT,
          message: 'This change has already been decided.',
        });
      }

      if (operation === AdminChangeOperation.UPDATE) {
        const live = await this.captureBaseline(entity, request.targetId as string, tx);

        if (live === null) {
          throw new ConflictException({
            code: ApiErrorCode.CONFLICT,
            message: 'The record this change applies to no longer exists.',
          });
        }

        const drifted = baselineDrift(
          entity,
          request.baseline as Record<string, unknown> | null,
          live,
        );

        if (drifted.length > 0) {
          throw new ConflictException({
            code: ApiErrorCode.CONFLICT,
            message:
              `This record changed after the request was raised (${drifted.join(', ')}). ` +
              'Reject it and raise a new one against the current values — approving it now ' +
              'would silently revert that change.',
          });
        }
      }

      const applied = await this.applyProposal(tx, entity, operation, request.targetId, proposal);

      /**
       * Read the record back, and audit *that* as the after state.
       *
       * Auditing the proposal instead looks equivalent and is not. A proposal
       * carries only the fields that operation may change — an UPDATE has no
       * `code`, because a code is set once — so diffing it against the full
       * baseline reports every immutable field as having changed to nothing. The
       * first run of this produced `changedFields: [code, name, parentBranchId]`
       * for a rename, which tells whoever reads it that a branch code moved when
       * it did not.
       *
       * It is also the only truthful account where applying does not write the
       * row it was given: a notification template supersedes rather than edits,
       * so the state afterwards lives at a different id entirely.
       */
      const after = await this.captureBaseline(entity, applied.targetId, tx);

      await tx.adminChangeRequest.update({
        where: { id },
        data: {
          status: AdminChangeStatus.APPLIED,
          decidedByStaffId: actor.staffId,
          decidedAt: now,
          decisionNote: note ?? null,
          appliedAt: now,
          targetId: applied.targetId,
        },
      });

      // In the same transaction, deliberately. An audit entry that commits
      // separately from the change it describes is not evidence of anything.
      await this.audit.record(
        {
          action: `${auditEntityName(entity)}.${operation === AdminChangeOperation.CREATE ? 'created' : 'updated'}`,
          entityType: auditEntityType(entity),
          entityId: applied.targetId,
          actor: auditActor,
          before: (request.baseline ?? null) as unknown,
          after,
          reason: `${request.reference}: ${request.changeReason}`,
          channel: 'STAFF_PORTAL',
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          sessionId: actor.sessionId,
          correlationId: actor.correlationId,
        },
        tx,
      );

      await this.audit.record(
        {
          action: 'admin_change.approved',
          entityType: 'AdminChangeRequest',
          entityId: id,
          actor: auditActor,
          after: {
            reference: request.reference,
            entity: request.entity,
            operation: request.operation,
            targetId: applied.targetId,
            requestedByStaffId: request.requestedByStaffId,
          },
          reason: note ?? request.changeReason,
          channel: 'STAFF_PORTAL',
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          sessionId: actor.sessionId,
          correlationId: actor.correlationId,
        },
        tx,
      );

      this.logger.log(
        `${request.reference} approved by ${actor.staffId} and applied to ${entity} ${applied.targetId}`,
      );
    });

    return this.get(id);
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  async list(filters: ChangeListFilters, actor: ActorContext) {
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

    const where = {
      status: filters.status ? (filters.status as AdminChangeStatus) : undefined,
      entity: filters.entity ? (filters.entity as AdminChangeEntity) : undefined,
      requestedByStaffId: filters.mine ? actor.staffId : undefined,
    };

    const [rows, total] = await Promise.all([
      this.prisma.adminChangeRequest.findMany({
        where,
        // Oldest first: an approval queue is worked from the front, and a
        // newest-first queue is one where the oldest request is never seen.
        orderBy: [{ status: 'asc' }, { requestedAt: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.adminChangeRequest.count({ where }),
    ]);

    const names = await this.staffNames(
      rows.flatMap((row) => [row.requestedByStaffId, row.decidedByStaffId]),
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        entity: row.entity,
        operation: row.operation,
        targetId: row.targetId,
        targetLabel: row.targetLabel,
        status: row.status,
        changeReason: row.changeReason,
        requestedByStaffId: row.requestedByStaffId,
        requestedByName: names.get(row.requestedByStaffId) ?? null,
        requestedAt: row.requestedAt.toISOString(),
        submittedAt: row.submittedAt?.toISOString() ?? null,
        decidedByName: row.decidedByStaffId ? names.get(row.decidedByStaffId) ?? null : null,
        decidedAt: row.decidedAt?.toISOString() ?? null,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async get(id: string) {
    const request = await this.requireRequest(id);

    const entity = request.entity as AdminChangeEntity;
    const proposal = request.proposed as Record<string, unknown>;
    const baseline = request.baseline as Record<string, unknown> | null;

    const names = await this.staffNames([request.requestedByStaffId, request.decidedByStaffId]);

    // Recomputed against the live record rather than stored, so an approver
    // opening a request sees whether it has gone stale *now* — not whether it
    // had when somebody last looked.
    const live =
      request.operation === AdminChangeOperation.UPDATE && request.targetId
        ? await this.captureBaseline(entity, request.targetId)
        : null;

    const drifted =
      request.status === AdminChangeStatus.PENDING_APPROVAL
        ? baselineDrift(entity, baseline, live)
        : [];

    return {
      id: request.id,
      reference: request.reference,
      entity: request.entity,
      operation: request.operation,
      targetId: request.targetId,
      targetLabel: request.targetLabel,
      status: request.status,
      changeReason: request.changeReason,
      proposed: proposal,
      baseline,
      changes: diffProposal(entity, baseline, proposal),
      /** Fields that moved under the request since it was raised. */
      drifted,
      warnings:
        entity === AdminChangeEntity.ROLE
          ? segregationWarnings((proposal['permissions'] as string[] | undefined) ?? [])
          : [],
      requestedByStaffId: request.requestedByStaffId,
      requestedByName: names.get(request.requestedByStaffId) ?? null,
      requestedAt: request.requestedAt.toISOString(),
      submittedAt: request.submittedAt?.toISOString() ?? null,
      decidedByStaffId: request.decidedByStaffId,
      decidedByName: request.decidedByStaffId
        ? names.get(request.decidedByStaffId) ?? null
        : null,
      decidedAt: request.decidedAt?.toISOString() ?? null,
      decisionNote: request.decisionNote,
      appliedAt: request.appliedAt?.toISOString() ?? null,
    };
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private async requireRequest(id: string) {
    const request = await this.prisma.adminChangeRequest.findUnique({ where: { id } });

    if (!request) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Change request not found.',
      });
    }

    return request;
  }

  private assertDecidable(
    request: { status: string; reference: string; requestedByStaffId: string },
    actor: ActorContext,
  ): void {
    if (request.status !== AdminChangeStatus.PENDING_APPROVAL) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `${request.reference} is ${humanise(request.status)} and is not awaiting a decision.`,
      });
    }

    if (request.requestedByStaffId === actor.staffId) {
      // The permission set already separates raising from approving. This
      // catches the person who holds both, which is the case the permission
      // model alone cannot see.
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'A change cannot be decided by the person who raised it.',
      });
    }
  }

  private async nextReference(): Promise<string> {
    const rows = await this.prisma.$queryRaw<{ nextval: bigint }[]>`
      SELECT nextval('admin_change_number_seq') AS nextval
    `;
    const next = rows[0]?.nextval;
    if (next === undefined) {
      throw new Error('Could not obtain a change reference.');
    }
    return `CHG-${new Date().getUTCFullYear()}-${String(Number(next)).padStart(6, '0')}`;
  }

  /**
   * The actor as an audit entry records them.
   *
   * The display name and role are snapshotted rather than referenced. Staff
   * leave and rows get anonymised; an audit entry that needs a live join to say
   * who acted eventually says nobody did.
   */
  private async auditActor(actor: ActorContext) {
    const names = await this.staffNames([actor.staffId]);
    return {
      type: 'STAFF',
      id: actor.staffId,
      name: names.get(actor.staffId) ?? null,
      role: actor.roles.join(','),
    };
  }

  private async staffNames(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (wanted.length === 0) return new Map();

    const rows = await this.prisma.staffUser.findMany({
      where: { id: { in: wanted } },
      select: { id: true, firstName: true, lastName: true },
    });

    return new Map(rows.map((row) => [row.id, `${row.firstName} ${row.lastName}`]));
  }

  /**
   * Checks the things a pure validator cannot: uniqueness, existence, cycles.
   *
   * Run when a request is raised *and* when it is edited, but not as a substitute
   * for the database's own constraints — a check-then-write is a race, and the
   * unique index is what actually guarantees the outcome. What this buys is a
   * readable message at the point somebody can still fix it, instead of a
   * constraint violation surfacing at approval time in front of a different
   * person.
   */
  private async assertProposalIsCoherent(
    entity: AdminChangeEntity,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: AdminProposal,
  ): Promise<void> {
    const creating = operation === AdminChangeOperation.CREATE;

    switch (entity) {
      case AdminChangeEntity.STAFF_USER: {
        const staff = proposal as StaffUserProposal;

        const clash = await this.prisma.staffUser.findFirst({
          where: {
            OR: [
              { email: staff.email },
              ...(staff.employeeNo ? [{ employeeNo: staff.employeeNo }] : []),
            ],
            ...(targetId ? { NOT: { id: targetId } } : {}),
          },
        });

        if (clash) {
          throw new ConflictException({
            code: ApiErrorCode.CONFLICT,
            message:
              clash.email === staff.email
                ? `${staff.email} already belongs to another staff member.`
                : `Employee number ${staff.employeeNo} is already in use.`,
          });
        }

        if (staff.branchId) {
          const branch = await this.prisma.branch.findUnique({ where: { id: staff.branchId } });
          if (!branch) {
            throw new UnprocessableEntityException({
              code: ApiErrorCode.VALIDATION_ERROR,
              message: 'That branch does not exist.',
            });
          }
        }
        return;
      }

      case AdminChangeEntity.ROLE: {
        const role = proposal as RoleProposal;

        if (creating && role.code) {
          const clash = await this.prisma.role.findUnique({ where: { code: role.code } });
          if (clash) {
            throw new ConflictException({
              code: ApiErrorCode.CONFLICT,
              message: `A role with the code ${role.code} already exists.`,
            });
          }
        }
        return;
      }

      case AdminChangeEntity.BRANCH: {
        const branch = proposal as BranchProposal;

        if (creating && branch.code) {
          const clash = await this.prisma.branch.findUnique({ where: { code: branch.code } });
          if (clash) {
            throw new ConflictException({
              code: ApiErrorCode.CONFLICT,
              message: `A branch with the code ${branch.code} already exists.`,
            });
          }
        }

        if (branch.parentBranchId) {
          const parent = await this.prisma.branch.findUnique({
            where: { id: branch.parentBranchId },
          });
          if (!parent) {
            throw new UnprocessableEntityException({
              code: ApiErrorCode.VALIDATION_ERROR,
              message: 'That parent branch does not exist.',
            });
          }
        }

        if (targetId) {
          const all = await this.prisma.branch.findMany({
            select: { id: true, parentBranchId: true },
          });
          const parents = new Map(all.map((row) => [row.id, row.parentBranchId]));

          if (createsBranchCycle(targetId, branch.parentBranchId, parents)) {
            throw new UnprocessableEntityException({
              code: ApiErrorCode.VALIDATION_ERROR,
              message:
                'That would make the branch its own ancestor, and every walk up the hierarchy would then run forever.',
            });
          }
        }
        return;
      }

      case AdminChangeEntity.APPROVAL_MATRIX: {
        const tier = proposal as ApprovalMatrixProposal;

        if (creating && tier.code) {
          const clash = await this.prisma.approvalMatrix.findUnique({ where: { code: tier.code } });
          if (clash) {
            throw new ConflictException({
              code: ApiErrorCode.CONFLICT,
              message: `An authority tier with the code ${tier.code} already exists.`,
            });
          }
        }
        return;
      }

      case AdminChangeEntity.NOTIFICATION_TEMPLATE: {
        const template = proposal as NotificationTemplateProposal;

        if (creating && template.code) {
          const clash = await this.prisma.notificationTemplate.findFirst({
            where: { code: template.code, channel: template.channel, locale: template.locale },
          });
          if (clash) {
            throw new ConflictException({
              code: ApiErrorCode.CONFLICT,
              message: `A ${template.channel} template for ${template.code} in ${template.locale} already exists.`,
            });
          }
        }
        return;
      }
    }
  }

  /**
   * Reads the administered fields of a live record.
   *
   * Only the governed fields, because this is what a pending request is compared
   * against and an unrelated write must not invalidate it. Returns null when the
   * record is gone.
   */
  private async captureBaseline(
    entity: AdminChangeEntity,
    targetId: string,
    client?: PrismaTransactionClient,
  ): Promise<Record<string, unknown> | null> {
    const db = client ?? this.prisma;

    switch (entity) {
      case AdminChangeEntity.STAFF_USER: {
        const staff = await db.staffUser.findUnique({
          where: { id: targetId },
          include: { roles: { include: { role: true } } },
        });
        if (!staff) return null;

        return {
          employeeNo: staff.employeeNo,
          email: staff.email,
          firstName: staff.firstName,
          lastName: staff.lastName,
          status: staff.status,
          branchId: staff.branchId,
          // Sorted so the comparison is about membership, not about the order
          // the join happened to return.
          roleCodes: staff.roles.map((assignment) => assignment.role.code).sort(),
        };
      }

      case AdminChangeEntity.ROLE: {
        const role = await db.role.findUnique({
          where: { id: targetId },
          include: { permissions: { include: { permission: true } } },
        });
        if (!role) return null;

        return {
          code: role.code,
          name: role.name,
          description: role.description,
          permissions: role.permissions.map((grant) => grant.permission.code).sort(),
        };
      }

      case AdminChangeEntity.BRANCH: {
        const branch = await db.branch.findUnique({ where: { id: targetId } });
        if (!branch) return null;

        return {
          code: branch.code,
          name: branch.name,
          isActive: branch.isActive,
          parentBranchId: branch.parentBranchId,
          addressLine1: branch.addressLine1,
          addressLine2: branch.addressLine2,
          city: branch.city,
          province: branch.province,
          postalCode: branch.postalCode,
          countryCode: branch.countryCode,
        };
      }

      case AdminChangeEntity.APPROVAL_MATRIX: {
        const tier = await db.approvalMatrix.findUnique({ where: { id: targetId } });
        if (!tier) return null;

        return {
          code: tier.code,
          name: tier.name,
          productId: tier.productId,
          branchId: tier.branchId,
          riskGrade: tier.riskGrade,
          // Stringified, never Number(). These are the ceilings that decide
          // whether an approval was within authority.
          minAmount: String(tier.minAmount),
          maxAmount: tier.maxAmount === null ? null : String(tier.maxAmount),
          currency: tier.currency,
          requiredRoleCode: tier.requiredRoleCode,
          stepNumber: tier.stepNumber,
          requiredApprovals: tier.requiredApprovals,
          allowsSelfApproval: tier.allowsSelfApproval,
          escalationHours: tier.escalationHours,
          escalationRoleCode: tier.escalationRoleCode,
          isActive: tier.isActive,
        };
      }

      case AdminChangeEntity.NOTIFICATION_TEMPLATE: {
        const template = await db.notificationTemplate.findUnique({ where: { id: targetId } });
        if (!template) return null;

        return {
          code: template.code,
          channel: template.channel,
          locale: template.locale,
          subject: template.subject,
          body: template.body,
          variables: [...template.variables].sort(),
          isActive: template.isActive,
        };
      }
    }
  }

  /** Writes the change through. Runs inside the approval transaction. */
  private async applyProposal(
    tx: PrismaTransactionClient,
    entity: AdminChangeEntity,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: AdminProposal,
  ): Promise<{ targetId: string }> {
    switch (entity) {
      case AdminChangeEntity.STAFF_USER:
        return this.applyStaffUser(tx, operation, targetId, proposal as StaffUserProposal);
      case AdminChangeEntity.ROLE:
        return this.applyRole(tx, operation, targetId, proposal as RoleProposal);
      case AdminChangeEntity.BRANCH:
        return this.applyBranch(tx, operation, targetId, proposal as BranchProposal);
      case AdminChangeEntity.APPROVAL_MATRIX:
        return this.applyApprovalMatrix(
          tx,
          operation,
          targetId,
          proposal as ApprovalMatrixProposal,
        );
      case AdminChangeEntity.NOTIFICATION_TEMPLATE:
        return this.applyNotificationTemplate(
          tx,
          operation,
          targetId,
          proposal as NotificationTemplateProposal,
        );
    }
  }

  private async applyStaffUser(
    tx: PrismaTransactionClient,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: StaffUserProposal,
  ): Promise<{ targetId: string }> {
    const roles = await tx.role.findMany({ where: { code: { in: proposal.roleCodes } } });

    if (roles.length !== proposal.roleCodes.length) {
      const found = new Set(roles.map((role) => role.code));
      const missing = proposal.roleCodes.filter((code) => !found.has(code));
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: `These roles are not in the database: ${missing.join(', ')}.`,
      });
    }

    const id =
      operation === AdminChangeOperation.CREATE
        ? (
            await tx.staffUser.create({
              data: {
                employeeNo: proposal.employeeNo as string,
                email: proposal.email,
                firstName: proposal.firstName,
                lastName: proposal.lastName,
                status: proposal.status,
                branchId: proposal.branchId,
                // No password. An account is created without credentials and
                // gains them through the sign-in flow — an administrator who can
                // set someone else's password can sign in as them, and every act
                // after that is attributed to the wrong person.
              },
            })
          ).id
        : (targetId as string);

    if (operation === AdminChangeOperation.UPDATE) {
      await tx.staffUser.update({
        where: { id },
        data: {
          email: proposal.email,
          firstName: proposal.firstName,
          lastName: proposal.lastName,
          status: proposal.status,
          branchId: proposal.branchId,
        },
      });
    }

    // Reconciled rather than replaced wholesale: deleting every assignment and
    // recreating it would churn `grantedAt` on roles the person kept, and that
    // timestamp is the answer to "since when did they hold this?".
    const existing = await tx.staffRoleAssignment.findMany({
      where: { staffId: id },
      include: { role: true },
    });

    const wanted = new Set(proposal.roleCodes);
    const held = new Set(existing.map((assignment) => assignment.role.code));

    const toRemove = existing.filter((assignment) => !wanted.has(assignment.role.code));
    const toAdd = roles.filter((role) => !held.has(role.code));

    if (toRemove.length > 0) {
      await tx.staffRoleAssignment.deleteMany({
        where: { id: { in: toRemove.map((assignment) => assignment.id) } },
      });
    }

    if (toAdd.length > 0) {
      await tx.staffRoleAssignment.createMany({
        data: toAdd.map((role) => ({ staffId: id, roleId: role.id, scopeBranchId: null })),
      });
    }

    return { targetId: id };
  }

  private async applyRole(
    tx: PrismaTransactionClient,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: RoleProposal,
  ): Promise<{ targetId: string }> {
    const id =
      operation === AdminChangeOperation.CREATE
        ? (
            await tx.role.create({
              data: {
                code: proposal.code as string,
                name: proposal.name,
                description: proposal.description,
                // Only the seeded roles are system roles. One created here is
                // ordinary configuration and stays fully editable.
                isSystem: false,
              },
            })
          ).id
        : (targetId as string);

    if (operation === AdminChangeOperation.UPDATE) {
      await tx.role.update({
        where: { id },
        data: { name: proposal.name, description: proposal.description },
      });
    }

    const permissions = await tx.permission.findMany({
      where: { code: { in: proposal.permissions } },
    });

    if (permissions.length !== proposal.permissions.length) {
      const found = new Set(permissions.map((permission) => permission.code));
      const missing = proposal.permissions.filter((code) => !found.has(code));
      throw new UnprocessableEntityException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message:
          `These permissions are in the catalogue but not in the database: ${missing.join(', ')}. ` +
          'Re-seed before granting them.',
      });
    }

    const existing = await tx.rolePermission.findMany({
      where: { roleId: id },
      include: { permission: true },
    });

    const wanted = new Set(proposal.permissions);
    const held = new Set(existing.map((grant) => grant.permission.code));

    const toRevoke = existing.filter((grant) => !wanted.has(grant.permission.code));
    const toGrant = permissions.filter((permission) => !held.has(permission.code));

    if (toRevoke.length > 0) {
      await tx.rolePermission.deleteMany({
        where: {
          roleId: id,
          permissionId: { in: toRevoke.map((grant) => grant.permissionId) },
        },
      });
    }

    if (toGrant.length > 0) {
      await tx.rolePermission.createMany({
        data: toGrant.map((permission) => ({ roleId: id, permissionId: permission.id })),
      });
    }

    return { targetId: id };
  }

  private async applyBranch(
    tx: PrismaTransactionClient,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: BranchProposal,
  ): Promise<{ targetId: string }> {
    const fields = {
      name: proposal.name,
      isActive: proposal.isActive,
      parentBranchId: proposal.parentBranchId,
      addressLine1: proposal.addressLine1,
      addressLine2: proposal.addressLine2,
      city: proposal.city,
      province: proposal.province,
      postalCode: proposal.postalCode,
      countryCode: proposal.countryCode,
    };

    if (operation === AdminChangeOperation.CREATE) {
      const created = await tx.branch.create({
        data: { code: proposal.code as string, ...fields },
      });
      return { targetId: created.id };
    }

    await tx.branch.update({ where: { id: targetId as string }, data: fields });
    return { targetId: targetId as string };
  }

  private async applyApprovalMatrix(
    tx: PrismaTransactionClient,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: ApprovalMatrixProposal,
  ): Promise<{ targetId: string }> {
    const fields = {
      name: proposal.name,
      productId: proposal.productId,
      branchId: proposal.branchId,
      riskGrade: proposal.riskGrade,
      minAmount: proposal.minAmount,
      maxAmount: proposal.maxAmount,
      currency: proposal.currency,
      requiredRoleCode: proposal.requiredRoleCode,
      stepNumber: proposal.stepNumber,
      requiredApprovals: proposal.requiredApprovals,
      allowsSelfApproval: proposal.allowsSelfApproval,
      escalationHours: proposal.escalationHours,
      escalationRoleCode: proposal.escalationRoleCode,
      isActive: proposal.isActive,
    };

    if (operation === AdminChangeOperation.CREATE) {
      const created = await tx.approvalMatrix.create({
        data: { code: proposal.code as string, ...fields },
      });
      return { targetId: created.id };
    }

    await tx.approvalMatrix.update({ where: { id: targetId as string }, data: fields });
    return { targetId: targetId as string };
  }

  /**
   * Templates are versioned rather than edited.
   *
   * A `Notification` records the `templateCode` and `templateVersion` it was
   * rendered from, which is the only way to answer "what exactly did we send
   * this customer?" months later. Editing a template in place rewrites the
   * answer for every message already sent under it. So an update supersedes:
   * the live row is deactivated and a new version inserted, exactly as a product
   * version is (ADR-0004).
   */
  private async applyNotificationTemplate(
    tx: PrismaTransactionClient,
    operation: AdminChangeOperation,
    targetId: string | null,
    proposal: NotificationTemplateProposal,
  ): Promise<{ targetId: string }> {
    if (operation === AdminChangeOperation.CREATE) {
      const created = await tx.notificationTemplate.create({
        data: {
          code: proposal.code as string,
          channel: proposal.channel,
          locale: proposal.locale,
          subject: proposal.subject,
          body: proposal.body,
          variables: proposal.variables,
          isActive: proposal.isActive,
          version: 1,
        },
      });
      return { targetId: created.id };
    }

    const current = await tx.notificationTemplate.findUnique({ where: { id: targetId as string } });
    if (!current) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'That template no longer exists.',
      });
    }

    const highest = await tx.notificationTemplate.findFirst({
      where: { code: current.code, channel: current.channel, locale: current.locale },
      orderBy: { version: 'desc' },
      select: { version: true },
    });

    await tx.notificationTemplate.update({
      where: { id: current.id },
      data: { isActive: false },
    });

    const superseding = await tx.notificationTemplate.create({
      data: {
        code: current.code,
        channel: current.channel,
        locale: current.locale,
        subject: proposal.subject,
        body: proposal.body,
        variables: proposal.variables,
        isActive: proposal.isActive,
        version: (highest?.version ?? current.version) + 1,
      },
    });

    return { targetId: superseding.id };
  }
}

function humanise(status: string): string {
  return status.toLowerCase().replace(/_/g, ' ');
}

/**
 * Merges a patch over the baseline, when there is a baseline and the payload is
 * shaped like one.
 *
 * Anything else is passed through untouched so that `validateProposal` produces
 * the message about it, rather than this failing on a payload it was never
 * meant to interpret.
 */
function mergeIfObject(
  entity: AdminChangeEntity,
  baseline: Record<string, unknown> | null,
  proposed: unknown,
): unknown {
  if (baseline === null) return proposed;
  if (typeof proposed !== 'object' || proposed === null || Array.isArray(proposed)) return proposed;

  return mergeOverBaseline(entity, baseline, proposed as Record<string, unknown>);
}

/** `staff_user`, `role`, … — the subject of the audit action. */
function auditEntityName(entity: AdminChangeEntity): string {
  return entity.toLowerCase();
}

/**
 * The aggregate type recorded on the audit row, matching the Prisma model.
 *
 * Hoisted out of the function so it is built once rather than on every entry,
 * and declared with `satisfies` so the values stay literal — an audit reader
 * filtering on `entityType` gets the exact set to offer rather than `string`.
 */
const AUDIT_ENTITY_TYPE = {
  STAFF_USER: 'StaffUser',
  ROLE: 'Role',
  BRANCH: 'Branch',
  APPROVAL_MATRIX: 'ApprovalMatrix',
  NOTIFICATION_TEMPLATE: 'NotificationTemplate',
} satisfies Record<AdminChangeEntity, string>;

function auditEntityType(entity: AdminChangeEntity): string {
  return AUDIT_ENTITY_TYPE[entity];
}
