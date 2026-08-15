import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, RequirePermissions } from '@los/auth';
import { PERMISSIONS, type AuthSubject } from '@los/permissions';
import { ApiErrorCode } from '@los/shared';
import { PrismaCustomerRepository } from '../infrastructure/prisma-customer.repository';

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
  constructor(private readonly customers: PrismaCustomerRepository) {}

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
