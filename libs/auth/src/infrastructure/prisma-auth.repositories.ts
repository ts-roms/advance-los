import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';
import type { RoleCode } from '@los/permissions';
import type { LockoutState } from '../domain/credential-policy';
import type { SessionRecord, SessionRepository } from '../domain/ports';
import type { StaffCredentialRecord, StaffDirectory } from '../application/staff-authentication.service';

/**
 * Prisma-backed staff directory.
 *
 * Role assignments are filtered by their effective window here rather than in
 * the service: a time-bounded grant that has lapsed must not appear in the
 * permission set, and doing that filtering in SQL keeps it out of every caller.
 */
@Injectable()
export class PrismaStaffDirectory implements StaffDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email: string): Promise<StaffCredentialRecord | null> {
    const staff = await this.prisma.staffUser.findFirst({
      where: { email, deletedAt: null },
      include: this.roleInclude(),
    });
    return staff ? this.toRecord(staff) : null;
  }

  async findById(staffId: string): Promise<StaffCredentialRecord | null> {
    const staff = await this.prisma.staffUser.findFirst({
      where: { id: staffId, deletedAt: null },
      include: this.roleInclude(),
    });
    return staff ? this.toRecord(staff) : null;
  }

  async recordFailedAttempt(staffId: string, state: LockoutState): Promise<void> {
    await this.prisma.staffUser.update({
      where: { id: staffId },
      data: { failedLoginCount: state.failedAttempts, lockedUntil: state.lockedUntil },
    });
  }

  async recordSuccessfulLogin(staffId: string, at: Date): Promise<void> {
    await this.prisma.staffUser.update({
      where: { id: staffId },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: at },
    });
  }

  async updatePasswordHash(staffId: string, hash: string): Promise<void> {
    await this.prisma.staffUser.update({
      where: { id: staffId },
      data: { passwordHash: hash, passwordUpdatedAt: new Date() },
    });
  }

  private roleInclude() {
    const now = new Date();
    return {
      roles: {
        where: {
          effectiveFrom: { lte: now },
          // A lapsed assignment carries no permissions.
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        },
        include: { role: true },
      },
    };
  }

  private toRecord(staff: unknown): StaffCredentialRecord {
    const row = staff as {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      status: string;
      passwordHash: string | null;
      branchId: string | null;
      failedLoginCount: number;
      lockedUntil: Date | null;
      roles: { role: { code: string } }[];
    };

    return {
      id: row.id,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      status: row.status,
      passwordHash: row.passwordHash,
      branchId: row.branchId,
      failedLoginCount: row.failedLoginCount,
      lockedUntil: row.lockedUntil,
      roleCodes: row.roles.map((assignment) => assignment.role.code as RoleCode),
    };
  }
}

@Injectable()
export class PrismaStaffSessionRepository implements SessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: {
    subjectId: string;
    tokenHash: string;
    expiresAt: Date;
    ipAddress?: string | null;
    userAgent?: string | null;
    deviceId?: string | null;
    mfaSatisfiedAt?: Date | null;
  }): Promise<SessionRecord> {
    const session = await this.prisma.staffSession.create({
      data: {
        staffId: input.subjectId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        deviceId: input.deviceId ?? null,
        mfaSatisfiedAt: input.mfaSatisfiedAt ?? null,
      },
    });

    return this.toRecord(session);
  }

  async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const session = await this.prisma.staffSession.findUnique({ where: { tokenHash } });
    return session ? this.toRecord(session) : null;
  }

  async touch(sessionId: string, at: Date): Promise<void> {
    await this.prisma.staffSession.update({
      where: { id: sessionId },
      data: { lastSeenAt: at },
    });
  }

  async revoke(sessionId: string, reason: string, at: Date): Promise<void> {
    await this.prisma.staffSession.update({
      where: { id: sessionId },
      data: { revokedAt: at, revokedReason: reason },
    });
  }

  async revokeAllForSubject(subjectId: string, reason: string, at: Date): Promise<number> {
    const result = await this.prisma.staffSession.updateMany({
      where: { staffId: subjectId, revokedAt: null },
      data: { revokedAt: at, revokedReason: reason },
    });
    return result.count;
  }

  private toRecord(session: unknown): SessionRecord {
    const row = session as {
      id: string;
      staffId: string;
      tokenHash: string;
      expiresAt: Date;
      revokedAt: Date | null;
      mfaSatisfiedAt: Date | null;
    };

    return {
      id: row.id,
      subjectId: row.staffId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      mfaSatisfiedAt: row.mfaSatisfiedAt,
    };
  }
}
