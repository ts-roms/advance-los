import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CurrentUser, RequirePermissions } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { ProductAdminService } from '../application/product-admin.service';

const DECIMAL = /^\d{1,15}(\.\d{1,6})?$/;

export class UpdateVersionDto {
  @IsOptional() @IsString() @Matches(DECIMAL) minAmount?: string;
  @IsOptional() @IsString() @Matches(DECIMAL) maxAmount?: string;
  @IsOptional() @IsString() @Matches(DECIMAL) amountStep?: string;

  @IsOptional() @IsInt() @Min(1) @Max(600) minTermMonths?: number;
  @IsOptional() @IsInt() @Min(1) @Max(600) maxTermMonths?: number;

  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsInt({ each: true }) allowedTermMonths?: number[];

  @IsOptional() @IsString() @Matches(DECIMAL) baseAnnualRate?: string;

  @IsOptional() @IsInt() @Min(18) @Max(100) minAge?: number;
  @IsOptional() @IsInt() @Min(18) @Max(100) maxAgeAtMaturity?: number;
  @IsOptional() @IsString() @Matches(DECIMAL) minMonthlyGrossIncome?: string;
  @IsOptional() @IsInt() @Min(0) @Max(600) minEmploymentMonths?: number;
  @IsOptional() @IsString() @Matches(DECIMAL) maxDebtToIncomeRatio?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000) minCreditScore?: number;

  @IsOptional() @IsBoolean() requiresCollateral?: boolean;
  @IsOptional() @IsBoolean() requiresGuarantor?: boolean;
  @IsOptional() @IsBoolean() allowsCoBorrower?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(5) maxCoBorrowers?: number;

  @IsOptional() @IsInt() @Min(0) @Max(180) firstPaymentOffsetDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(90) gracePeriodDays?: number;

  @IsOptional() @IsString() @Matches(DECIMAL) latePenaltyRate?: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) latePenaltyGraceDays?: number;

  @IsOptional() @IsString() @MaxLength(500) changeReason?: string;
}

export class PublishVersionDto {
  /**
   * Required, and not defaulted.
   *
   * The reason is the only durable record of *why* the terms of every loan
   * written from now on are what they are. A blank one turns the version
   * history into a list of dates.
   */
  @IsString() @MinLength(8) @MaxLength(500) changeReason!: string;

  @IsOptional() @IsISO8601() effectiveFrom?: string;
}

@ApiTags('Product administration')
@Controller({ path: 'admin/products', version: '1' })
export class ProductAdminController {
  constructor(private readonly products: ProductAdminService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  @ApiOperation({ summary: 'Every product with its version history.' })
  async list() {
    return { items: await this.products.listAll() };
  }

  @Get('versions/:versionId')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  @ApiOperation({ summary: 'A product version in full.' })
  async getVersion(@Param('versionId') versionId: string) {
    return this.products.getVersion(versionId);
  }

  @Post(':code/versions')
  @RequirePermissions(PERMISSIONS.PRODUCT_CREATE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Draft a new version from the current one.',
    description:
      'A version in force is never edited — applications pin the version they were quoted ' +
      'under, so editing one would rewrite the terms of files already decided. Fees, document ' +
      'requirements and eligibility rules are copied with it.',
  })
  async draft(@Param('code') code: string, @CurrentUser() staff: AuthSubject) {
    return this.products.draftFrom(code, staff.staffId);
  }

  @Patch('versions/:versionId')
  @RequirePermissions(PERMISSIONS.PRODUCT_UPDATE)
  @ApiOperation({ summary: 'Edit a draft version. Anything else is refused.' })
  async update(@Param('versionId') versionId: string, @Body() body: UpdateVersionDto) {
    return this.products.updateDraft(versionId, body);
  }

  @Post('versions/:versionId/submit')
  @RequirePermissions(PERMISSIONS.PRODUCT_UPDATE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Submit a draft for approval.',
    description:
      'Freezes the draft. Without this step a version could be edited between the approver ' +
      'reading it and putting it into force.',
  })
  async submit(@Param('versionId') versionId: string, @CurrentUser() staff: AuthSubject) {
    return this.products.submitForApproval(versionId, staff.staffId);
  }

  @Post('versions/:versionId/publish')
  @RequirePermissions(PERMISSIONS.PRODUCT_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Put a draft into force.',
    description:
      'Requires PRODUCT_APPROVE, which the administrator who drafts versions deliberately ' +
      'does not hold, and refuses the drafter by name — maker-checker is about the act, not ' +
      'only the capability. Supersedes the version it replaces in the same transaction.',
  })
  async publish(
    @Param('versionId') versionId: string,
    @Body() body: PublishVersionDto,
    @CurrentUser() staff: AuthSubject,
  ) {
    return this.products.publish(versionId, {
      staffId: staff.staffId,
      changeReason: body.changeReason,
      effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : undefined,
    });
  }
}
