import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { StaffAuthenticationService } from '../application/staff-authentication.service';
import { CurrentUser, Public, type AuthenticatedRequest } from './decorators';
import { SESSION_COOKIE_NAME } from './session.guard';
import type { AuthSubject } from '@los/permissions';

export class SignInDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(1, { message: 'Enter your password.' })
  // Bounded so an enormous value cannot be used to make argon2 hash megabytes.
  @MaxLength(256)
  password!: string;
}

@ApiTags('Authentication')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly auth: StaffAuthenticationService,
    private readonly config: ConfigService,
  ) {}

  @Post('staff/sign-in')
  @Public()
  // Far tighter than the global limit. Sign-in is the endpoint an attacker
  // hammers, and argon2 verification is deliberately expensive, so an unbounded
  // rate here is both a credential-stuffing vector and a way to exhaust CPU.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in a staff user and start a session.' })
  async signIn(
    @Body() body: SignInDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ttlSeconds = Number(this.config.get('AUTH_SESSION_TTL_SECONDS') ?? 43_200);

    const result = await this.auth.signIn({
      email: body.email,
      password: body.password,
      sessionTtlSeconds: ttlSeconds,
      ipAddress: request.ip ?? null,
      userAgent: request.header('user-agent') ?? null,
    });

    response.cookie(SESSION_COOKIE_NAME, result.token, {
      // Unreachable from JavaScript, so an XSS bug cannot steal the session.
      httpOnly: true,
      secure: this.config.get('AUTH_COOKIE_SECURE') === true,
      // `strict` would drop the cookie when staff arrive via a link in an
      // internal tool or an email notification, logging them out for no reason.
      // `lax` still blocks the cross-site POST that CSRF depends on.
      sameSite: 'lax',
      path: '/',
      maxAge: ttlSeconds * 1000,
    });

    return {
      displayName: result.displayName,
      expiresAt: result.expiresAt.toISOString(),
      roles: result.subject.roleCodes,
      permissions: result.subject.permissions,
      branchId: result.subject.branchId,
      // Returned for non-browser callers. Browsers should rely on the cookie and
      // ignore this — storing it in localStorage would undo the HttpOnly
      // protection above.
      token: result.token,
    };
  }

  @Post('staff/sign-out')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke the current session.' })
  async signOut(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const token = cookies?.[SESSION_COOKIE_NAME];

    if (token) {
      // Revoked server-side, not merely forgotten client-side: clearing the
      // cookie alone would leave a stolen token valid until it expired.
      await this.auth.signOut(token);
    }

    response.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  }

  @Get('me')
  @Public()
  @ApiOperation({ summary: 'Describe the current session, if there is one.' })
  me(@CurrentUser() subject: AuthSubject | undefined, @Req() request: AuthenticatedRequest) {
    if (!subject) {
      return { authenticated: false as const };
    }

    return {
      authenticated: true as const,
      staffId: subject.staffId,
      roles: subject.roleCodes,
      permissions: subject.permissions,
      branchId: subject.branchId,
      sessionId: request.sessionId,
    };
  }
}
