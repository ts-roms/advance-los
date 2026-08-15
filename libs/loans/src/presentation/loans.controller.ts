import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, RequirePermissions, type AuthenticatedRequest } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { ApiErrorCode, PROCESS_COORDINATOR, type ProcessCoordinator } from '@los/shared';
import { BookingService } from '../application/booking.service';

export class SignContractDto {
  @IsString() @MinLength(2) @MaxLength(200) signatoryName!: string;
}

export class DisburseDto {
  @IsIn(['BANK_TRANSFER', 'INSTAPAY', 'PESONET', 'CHEQUE', 'CASH', 'DEALER_PAYMENT'])
  method!: string;

  @IsString() @MinLength(2) @MaxLength(200) beneficiaryName!: string;

  @IsString()
  @Matches(/^[0-9]{6,20}$/, { message: 'beneficiaryAccountNumber must be 6 to 20 digits.' })
  beneficiaryAccountNumber!: string;

  @IsOptional() @IsString() @MaxLength(100) beneficiaryBank?: string;
}

@ApiTags('Loans')
@Controller({ version: '1' })
export class LoansController {
  constructor(
    private readonly booking: BookingService,
    @Inject(PROCESS_COORDINATOR) private readonly coordinator: ProcessCoordinator,
  ) {}

  @Post('applications/:id/accept-offer')
  @RequirePermissions(PERMISSIONS.APPLICATION_UPDATE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept the approved offer and issue the contract.',
    description:
      'The contract snapshots its terms rather than referencing the application, because it is ' +
      'the document the borrower signs. Repeating the call returns the existing contract.',
  })
  async acceptOffer(
    @Param('id') id: string,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    const contract = await this.booking.acceptOffer(id, {
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });

    await this.coordinator.offerAccepted(id);
    return contract;
  }

  @Post('applications/:id/sign-contract')
  @RequirePermissions(PERMISSIONS.APPLICATION_UPDATE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Record the signature and book the loan account.',
    description:
      'Writes the amortisation schedule once. It is never recalculated — restructuring ' +
      'supersedes it with a new revision so the original stays provable.',
  })
  async signContract(
    @Param('id') id: string,
    @Body() body: SignContractDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest & { ip?: string; headers?: Record<string, unknown> },
  ) {
    return this.booking.signContract(id, {
      signatoryName: body.signatoryName,
      ipAddress: request.ip ?? null,
      userAgent: (request.headers?.['user-agent'] as string | undefined) ?? null,
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Post('loans/:id/disburse')
  @RequirePermissions(PERMISSIONS.DISBURSEMENT_RELEASE)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'Required. Money movement is idempotent on this key: a retry returns the original ' +
      'result rather than paying twice.',
  })
  @ApiOperation({ summary: 'Release the funds and open the ledger.' })
  async disburse(
    @Param('id') id: string,
    @Body() body: DisburseDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!idempotencyKey || idempotencyKey.length < 8) {
      // Refused rather than generated server-side: a key the server invents is
      // different on every retry and therefore guarantees nothing.
      throw new BadRequestException({
        code: ApiErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        message: 'An Idempotency-Key header of at least 8 characters is required.',
      });
    }

    return this.booking.disburse(id, {
      idempotencyKey,
      method: body.method,
      beneficiaryName: body.beneficiaryName,
      beneficiaryAccountNumber: body.beneficiaryAccountNumber,
      beneficiaryBank: body.beneficiaryBank ?? null,
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Get('loans/:id')
  @RequirePermissions(PERMISSIONS.LOAN_READ)
  @ApiOperation({ summary: 'The loan account with its schedule and ledger.' })
  async getAccount(@Param('id') id: string) {
    return this.booking.getAccount(id);
  }
}
