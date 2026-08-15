import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { HttpCode, HttpStatus } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '@los/auth';
import { PERMISSIONS, type AuthSubject } from '@los/permissions';
import { ApiErrorCode, PROCESS_COORDINATOR, type ProcessCoordinator } from '@los/shared';
import { Inject } from '@nestjs/common';
import { PrismaCustomerRepository } from '../infrastructure/prisma-customer.repository';


const DECIMAL = /^\d{1,15}(\.\d{1,4})?$/;

export class AddEmploymentDto {
  @IsString() @MinLength(1) @MaxLength(200) employerName!: string;
  @IsOptional() @IsString() @MaxLength(100) position?: string;
  @IsIn(['REGULAR', 'PROBATIONARY', 'CONTRACTUAL', 'PROJECT_BASED', 'PART_TIME', 'SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCE', 'OVERSEAS_WORKER'])
  employmentType!: string;
  @IsDateString() startDate!: string;
  @IsString() @Matches(DECIMAL) monthlyBasicSalary!: string;
  @IsString() @Matches(DECIMAL) statutoryDeductions!: string;
}

export class AddLiabilityDto {
  @IsIn(['CREDIT_CARD', 'PERSONAL_LOAN', 'SALARY_LOAN', 'HOUSING_LOAN', 'AUTO_LOAN', 'MOTORCYCLE_LOAN', 'APPLIANCE_LOAN', 'BUSINESS_LOAN', 'COOPERATIVE_LOAN', 'INFORMAL_LOAN', 'OTHER'])
  type!: string;
  @IsString() @MinLength(1) @MaxLength(200) creditorName!: string;
  @IsString() @Matches(DECIMAL) outstandingBalance!: string;
  @IsString() @Matches(DECIMAL) monthlyPayment!: string;
}

export class VerifyKycDto {
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  riskRating!: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CreateCustomerDto {
  @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @IsOptional() @IsString() @MaxLength(100) middleName?: string;
  @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsEmail({}, { message: 'Enter a valid email address.' }) @MaxLength(320) email!: string;

  @IsString()
  @Matches(/^\+?[0-9]{10,15}$/, { message: 'Enter a valid mobile number.' })
  mobileNumber!: string;

  @IsDateString({}, { message: 'Enter the date of birth as YYYY-MM-DD.' })
  dateOfBirth!: string;

  @IsIn(['SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED', 'DIVORCED'])
  civilStatus!: string;
}

/**
 * Customer records, for staff.
 *
 * Every route requires an explicit permission. The guard denies by default, so
 * omitting the decorator would fail closed rather than expose customer data.
 */
@ApiTags('Customers')
@Controller({ path: 'customers', version: '1' })
export class CustomersController {
  constructor(
    private readonly customers: PrismaCustomerRepository,
    @Inject(PROCESS_COORDINATOR) private readonly coordinator: ProcessCoordinator,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.CUSTOMER_CREATE)
  @ApiOperation({ summary: 'Create a customer record.' })
  async create(@Body() body: CreateCustomerDto, @CurrentUser() _staff: AuthSubject) {
    // Checked explicitly so the response is a clear conflict rather than a
    // unique-constraint violation surfacing as a generic 409.
    const existing = await this.customers.findByEmail(body.email);
    if (existing) {
      throw new ConflictException({
        code: ApiErrorCode.EMAIL_ALREADY_REGISTERED,
        message: 'A customer with this email address already exists.',
      });
    }

    const customer = await this.customers.create({
      firstName: body.firstName,
      middleName: body.middleName ?? null,
      lastName: body.lastName,
      email: body.email,
      mobileNumber: body.mobileNumber,
      dateOfBirth: new Date(body.dateOfBirth),
      civilStatus: body.civilStatus,
    });

    return this.present(customer);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  @ApiOperation({ summary: 'Search customers by name or customer number.' })
  async search(@Query('q') term?: string) {
    if (!term || term.trim().length < 2) {
      // A one-character search matches most of the book; requiring two is a
      // cheap guard against using search as a bulk-extraction path.
      return { items: [] };
    }
    const customers = await this.customers.search(term.trim());
    return { items: customers.map((customer) => this.present(customer)) };
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  @ApiOperation({ summary: 'Get a customer record.' })
  async getOne(@Param('id') id: string) {
    const customer = await this.customers.findById(id);
    if (!customer) {
      throw new NotFoundException({
        code: ApiErrorCode.CUSTOMER_NOT_FOUND,
        message: 'Customer not found.',
      });
    }
    return this.present(customer);
  }

  @Post(':id/employments')
  @RequirePermissions(PERMISSIONS.CUSTOMER_UPDATE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Record current employment and its declared salary.' })
  async addEmployment(@Param('id') id: string, @Body() body: AddEmploymentDto) {
    await this.requireCustomer(id);
    await this.customers.addEmployment(id, {
      employerName: body.employerName,
      position: body.position ?? null,
      employmentType: body.employmentType,
      startDate: new Date(body.startDate),
      monthlyBasicSalary: body.monthlyBasicSalary,
      statutoryDeductions: body.statutoryDeductions,
    });
    return { recorded: true };
  }

  @Post(':id/liabilities')
  @RequirePermissions(PERMISSIONS.CUSTOMER_UPDATE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Record a declared existing obligation.' })
  async addLiability(@Param('id') id: string, @Body() body: AddLiabilityDto) {
    await this.requireCustomer(id);
    await this.customers.addLiability(id, body);
    return { recorded: true };
  }

  @Post(':id/incomes/verify')
  @RequirePermissions(PERMISSIONS.DOCUMENT_VERIFY)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mark the customer’s declared income as verified.',
    description:
      'Interim bulk action gated on document.verify: real verification is per source, ' +
      'against specific documents, once that review surface exists. Unverified income ' +
      'counts for nothing in affordability, so this is the step that makes an ' +
      'assessment possible.',
  })
  async verifyIncomes(@Param('id') id: string) {
    await this.requireCustomer(id);
    const verified = await this.customers.verifyIncomes(id);
    return { verified };
  }

  @Post(':id/kyc/verify')
  @RequirePermissions(PERMISSIONS.KYC_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Record completed KYC verification.',
    description:
      'Creates the KYC case (the authoritative, append-only history) and updates the ' +
      'denormalised customer status in one transaction. Verification expires after one ' +
      'year. Credit assessment refuses to run without it.',
  })
  async verifyKyc(
    @Param('id') id: string,
    @Body() body: VerifyKycDto,
    @CurrentUser() staff: AuthSubject,
  ) {
    await this.requireCustomer(id);
    await this.customers.verifyKyc({
      customerId: id,
      reviewedByStaffId: staff.staffId,
      riskRating: body.riskRating,
      note: body.note ?? null,
    });
    // Wake any origination workflows waiting on this customer's identity. A
    // customer may have several applications in flight; each has its own
    // workflow, and a signal to a finished one is a no-op.
    const applications = await this.customers.applicationIdsFor(id);
    for (const applicationId of applications) {
      await this.coordinator.identityVerified(applicationId);
    }

    return { kycStatus: 'VERIFIED', applicationsNotified: applications.length };
  }

  private async requireCustomer(id: string) {
    const customer = await this.customers.findById(id);
    if (!customer) {
      throw new NotFoundException({
        code: ApiErrorCode.CUSTOMER_NOT_FOUND,
        message: 'Customer not found.',
      });
    }
    return customer;
  }

  /**
   * Shapes a customer for the wire.
   *
   * Date of birth is reduced to a date string, and nothing sensitive — no
   * government ID, no bank account — appears here. Those require
   * `customer.read_sensitive` and a separate, audited path.
   */
  private present(customer: {
    id: string;
    customerNumber: string;
    firstName: string;
    lastName: string;
    email: string;
    mobileNumber: string;
    dateOfBirth: Date;
    civilStatus: string;
    status: string;
    kycStatus: string;
  }) {
    return {
      id: customer.id,
      customerNumber: customer.customerNumber,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email,
      mobileNumber: customer.mobileNumber,
      dateOfBirth: customer.dateOfBirth.toISOString().slice(0, 10),
      civilStatus: customer.civilStatus,
      status: customer.status,
      kycStatus: customer.kycStatus,
    };
  }
}
