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
  Query,
  Req,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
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
import { CurrentUser, RequirePermissions, type AuthenticatedRequest } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { ApiErrorCode, PROCESS_COORDINATOR, type ProcessCoordinator } from '@los/shared';
import { BookingService } from '../application/booking.service';
import { PaymentPostingService } from '../application/payment-posting.service';
import { ServicingJobsService } from '../application/servicing-jobs.service';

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

export class RunServicingDto {
  /**
   * The date to age against. Defaults to now.
   *
   * Settable because a run that missed a night must be able to age to the date
   * it should have run for, not to today — otherwise a loan silently skips a
   * day of arrears.
   */
  @IsOptional() @IsISO8601() asOf?: string;

  /**
   * Re-run a date another run already holds.
   *
   * An operator deliberately replaying a day is a different thing from a second
   * worker colliding with the first, and only the second should be refused. The
   * run is idempotent either way, so this costs nothing but honesty about
   * intent.
   */
  @IsOptional() @IsBoolean() force?: boolean;
}

export class ReversePaymentDto {
  /**
   * Required, and not defaulted.
   *
   * A reversal takes money back off a borrower's account. "Why" is the only
   * thing that distinguishes a correction from an error, and it is what the
   * borrower will be told.
   */
  @IsString() @MinLength(4) @MaxLength(500) reason!: string;
}

export class LoanQueryDto {
  @IsOptional()
  @IsIn(['PENDING_DISBURSEMENT', 'ACTIVE', 'CLOSED', 'SETTLED', 'WRITTEN_OFF', 'RESTRUCTURED'])
  status?: string;

  /** Loans in arrears. A measurement, not a status — see ServicingJobsService. */
  @IsOptional() @IsIn(['true']) delinquent?: string;

  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class PostPaymentDto {
  /**
   * A decimal string, not a number. A JSON number cannot hold 0.1 exactly, and
   * a payment that arrives a fraction of a centavo short is a discrepancy no
   * one can explain.
   */
  @IsString()
  @Matches(/^\d{1,15}(\.\d{1,4})?$/, {
    message: 'amount must be a positive decimal string with at most 4 decimal places.',
  })
  amount!: string;

  @IsIn([
    'CASH',
    'BANK_TRANSFER',
    'INSTAPAY',
    'PESONET',
    'CHEQUE',
    'SALARY_DEDUCTION',
    'AUTO_DEBIT',
    'OVER_THE_COUNTER',
  ])
  method!: string;

  /** The value date. Defaults to now; a back-dated payment states its own. */
  @IsOptional() @IsISO8601() receivedAt?: string;

  @IsOptional() @IsString() @MaxLength(100) externalReference?: string;
}

@ApiTags('Loans')
@Controller({ version: '1' })
export class LoansController {
  constructor(
    private readonly booking: BookingService,
    private readonly payments: PaymentPostingService,
    private readonly servicing: ServicingJobsService,
    @Inject(PROCESS_COORDINATOR) private readonly coordinator: ProcessCoordinator,
  ) {}

  /** Shared by disbursement and payment posting: both move money. */
  private requireIdempotencyKey(key: string | undefined): string {
    if (!key || key.length < 8) {
      // Refused rather than generated server-side: a key the server invents is
      // different on every retry and therefore guarantees nothing.
      throw new BadRequestException({
        code: ApiErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        message: 'An Idempotency-Key header of at least 8 characters is required.',
      });
    }
    return key;
  }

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
    return this.booking.disburse(id, {
      idempotencyKey: this.requireIdempotencyKey(idempotencyKey),
      method: body.method,
      beneficiaryName: body.beneficiaryName,
      beneficiaryAccountNumber: body.beneficiaryAccountNumber,
      beneficiaryBank: body.beneficiaryBank ?? null,
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Get('collections')
  @RequirePermissions(PERMISSIONS.COLLECTION_READ)
  @ApiOperation({ summary: 'Delinquent accounts, worst first.' })
  async collections() {
    return { items: await this.servicing.delinquentAccounts() };
  }

  @Post('servicing/run')
  @RequirePermissions(PERMISSIONS.LOAN_RESTRUCTURE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run the daily servicing pass now.',
    description:
      'Normally scheduled. Exposed so an operator can re-run it after an outage and so the ' +
      'behaviour can be exercised on demand — the run is idempotent, so a second pass over the ' +
      'same day changes nothing.',
  })
  async runServicing(@Body() body: RunServicingDto) {
    return this.servicing.runDailyServicing(body.asOf ? new Date(body.asOf) : undefined, {
      force: body.force === true,
    });
  }

  @Get('servicing/runs')
  @RequirePermissions(PERMISSIONS.LOAN_READ)
  @ApiOperation({
    summary: 'Recent servicing runs.',
    description: 'What ran, when, what it did and what it could not do.',
  })
  async servicingRuns() {
    return { items: await this.servicing.recentRuns() };
  }

  @Get('loans')
  @RequirePermissions(PERMISSIONS.LOAN_READ)
  @ApiOperation({ summary: 'The servicing list, branch-scoped and paginated.' })
  async listAccounts(@Query() query: LoanQueryDto, @CurrentUser() staff: AuthSubject) {
    return this.booking.listAccounts(staff, {
      status: query.status,
      delinquentOnly: query.delinquent === 'true',
      q: query.q,
      page: query.page ?? 1,
      pageSize: Math.min(query.pageSize ?? 25, 100),
    });
  }

  @Post('loans/:id/payments')
  @RequirePermissions(PERMISSIONS.PAYMENT_POST)
  @HttpCode(HttpStatus.CREATED)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'Required. A retry returns the original receipt rather than crediting the borrower twice.',
  })
  @ApiOperation({
    summary: 'Post a repayment.',
    description:
      'Applied oldest period first, penalties then interest then principal within each period. ' +
      'Anything left over is held as unapplied rather than forced onto a bucket.',
  })
  async postPayment(
    @Param('id') id: string,
    @Body() body: PostPaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.payments.post(id, {
      idempotencyKey: this.requireIdempotencyKey(idempotencyKey),
      amount: body.amount,
      method: body.method,
      receivedAt: body.receivedAt ? new Date(body.receivedAt) : null,
      externalReference: body.externalReference ?? null,
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Post('payments/:paymentId/reverse')
  @RequirePermissions(PERMISSIONS.PAYMENT_REVERSE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reverse a posted payment.',
    description:
      'A bounced cheque, a misapplied receipt. Nothing is deleted: each entry the payment ' +
      'wrote gets a REVERSAL naming it, the receipt flips to REVERSED, and the periods it ' +
      'settled are opened again. Reversing twice is a retry, not a second reversal.',
  })
  async reversePayment(
    @Param('paymentId') paymentId: string,
    @Body() body: ReversePaymentDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.payments.reverse(paymentId, {
      reason: body.reason,
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Get('loans/:id/payments')
  @RequirePermissions(PERMISSIONS.PAYMENT_READ)
  @ApiOperation({ summary: 'Receipts posted against this loan.' })
  async listPayments(@Param('id') id: string) {
    return this.payments.list(id);
  }

  @Get('loans/:id')
  @RequirePermissions(PERMISSIONS.LOAN_READ)
  @ApiOperation({ summary: 'The loan account with its schedule and ledger.' })
  async getAccount(@Param('id') id: string) {
    return this.booking.getAccount(id);
  }
}
