import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  CurrentCustomer,
  CustomerAuthenticationService,
  CustomerRoute,
  Public,
  type CustomerSubject,
} from '@los/auth';
import { PortalService } from '../application/portal.service';

export class CustomerSignInDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(1, { message: 'Enter your password.' })
  @MaxLength(256)
  password!: string;
}

/**
 * The borrower portal.
 *
 * Every route below takes the customer from the session, never from the URL or
 * the body. There is no `GET /portal/customers/:id` and there will not be: an
 * endpoint that accepts a customer id is an endpoint that can be given someone
 * else's, and no amount of checking afterwards is as reliable as not offering
 * the parameter in the first place.
 *
 * Ids that *do* appear in these paths — an application, a loan — are checked
 * against the session's customer inside the service, which returns "not found"
 * rather than "forbidden" for someone else's record. Whether a given loan
 * number exists is not a borrower's business to learn.
 */
@ApiTags('Customer portal')
@Controller({ path: 'portal', version: '1' })
export class PortalController {
  constructor(
    private readonly portal: PortalService,
    private readonly auth: CustomerAuthenticationService,
    private readonly config: ConfigService,
  ) {}

  @Post('sign-in')
  @Public()
  // Tighter than the global limit, as with staff sign-in: this is the endpoint
  // an attacker hammers, and argon2 is deliberately expensive.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in to the borrower portal.' })
  async signIn(
    @Body() body: CustomerSignInDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ttlSeconds = Number(this.config.get('CUSTOMER_SESSION_TTL_SECONDS') ?? 3_600);

    const result = await this.auth.signIn({
      email: body.email,
      password: body.password,
      sessionTtlSeconds: ttlSeconds,
      ipAddress: request.ip ?? null,
      userAgent: request.header('user-agent') ?? null,
    });

    response.cookie(CUSTOMER_SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      secure: this.config.get('AUTH_COOKIE_SECURE') === true,
      sameSite: 'lax',
      maxAge: ttlSeconds * 1000,
      path: '/',
    });

    return { customer: result.customer, expiresAt: result.expiresAt.toISOString() };
  }

  @Post('sign-out')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'End the portal session.' })
  async signOut(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const token = cookies?.[CUSTOMER_SESSION_COOKIE_NAME];
    if (token) await this.auth.signOut(token);

    response.clearCookie(CUSTOMER_SESSION_COOKIE_NAME, { path: '/' });
  }

  @Get('me')
  @Public()
  @ApiOperation({
    summary: 'Who is signed in.',
    description:
      'Public and answers `{ authenticated: false }` rather than 401, so the portal can render ' +
      'a signed-out state without treating it as an error.',
  })
  async me(@Req() request: Request) {
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const token = cookies?.[CUSTOMER_SESSION_COOKIE_NAME];
    if (!token) return { authenticated: false };

    const resolved = await this.auth.resolveSession(token);
    return resolved ? { authenticated: true, customer: resolved.subject } : { authenticated: false };
  }

  @Get('applications')
  @CustomerRoute()
  @ApiOperation({ summary: 'My applications, newest first.' })
  async applications(@CurrentCustomer() customer: CustomerSubject) {
    return { items: await this.portal.applications(customer.customerId) };
  }

  @Get('applications/:id')
  @CustomerRoute()
  @ApiOperation({ summary: 'One of my applications, with its progress.' })
  async application(@CurrentCustomer() customer: CustomerSubject, @Param('id') id: string) {
    return this.portal.application(customer.customerId, id);
  }

  @Post('applications/:id/accept-offer')
  @CustomerRoute()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept my approved offer.',
    description:
      'The borrower accepting their own offer, which is what acceptance means. Staff can also ' +
      'record it on their behalf for a branch application; both paths reach the same booking ' +
      'service and the same idempotency.',
  })
  async acceptOffer(@CurrentCustomer() customer: CustomerSubject, @Param('id') id: string) {
    return this.portal.acceptOffer(customer.customerId, id);
  }

  @Get('loans')
  @CustomerRoute()
  @ApiOperation({ summary: 'My loans.' })
  async loans(@CurrentCustomer() customer: CustomerSubject) {
    return { items: await this.portal.loans(customer.customerId) };
  }

  @Get('loans/:id')
  @CustomerRoute()
  @ApiOperation({
    summary: 'One of my loans, with its schedule and what I have paid.',
    description:
      'The schedule and receipts, not the raw ledger. A borrower needs to know what is due and ' +
      'what they have paid; debits, credits and running balances are an accounting view.',
  })
  async loan(@CurrentCustomer() customer: CustomerSubject, @Param('id') id: string) {
    return this.portal.loan(customer.customerId, id);
  }
}
