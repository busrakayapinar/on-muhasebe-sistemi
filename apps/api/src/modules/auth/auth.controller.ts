import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  activeTenantSchema,
  forgotPasswordSchema,
  type LoginInput,
  loginSchema,
  type Me,
  type MfaDisableInput,
  mfaDisableSchema,
  mfaEnableSchema,
  type MfaSetup,
  type MfaState,
  type MfaVerifyInput,
  mfaVerifySchema,
  type RecoveryCodes,
  type RegisterInput,
  registerSchema,
  type ResetPasswordInput,
  resetPasswordSchema,
  type SessionList,
  type VerifyEmailInput,
  verifyEmailSchema,
} from '@on-muhasebe/shared';
import type { Request, Response } from 'express';
import {
  Auth,
  type AuthContext,
  PartialSession,
  Public,
  SignedIn,
} from '../../common/access/access.decorator';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AuthService, type Client } from './auth.service';
import { MfaService } from './mfa.service';
import { type IssuedSession, SessionService } from './session.service';

const clientOf = (request: Request): Client => ({
  ip: request.ip ?? '',
  userAgent: request.header('user-agent'),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
  ) {}

  private respond(response: Response, session: IssuedSession): { mfaState: MfaState } {
    this.sessions.writeCookie(response, session);
    return { mfaState: session.mfaState };
  }

  @Post('register')
  @Public()
  @HttpCode(202)
  register(
    @Body(new ZodPipe(registerSchema)) body: RegisterInput,
    @Req() request: Request,
  ): Promise<void> {
    return this.auth.register(body, clientOf(request));
  }

  @Post('verify-email')
  @Public()
  @HttpCode(200)
  async verifyEmail(
    @Body(new ZodPipe(verifyEmailSchema)) body: VerifyEmailInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respond(response, await this.auth.verifyEmail(body, clientOf(request)));
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respond(response, await this.auth.login(body, clientOf(request)));
  }

  @Post('logout')
  @PartialSession()
  @HttpCode(204)
  async logout(
    @Auth() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.revoke(auth, auth.sessionId);
    this.sessions.clearCookie(response);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(202)
  forgotPassword(
    @Body(new ZodPipe(forgotPasswordSchema)) body: { email: string },
    @Req() request: Request,
  ): Promise<void> {
    return this.auth.forgotPassword(body.email, clientOf(request));
  }

  @Post('reset-password')
  @Public()
  @HttpCode(204)
  resetPassword(
    @Body(new ZodPipe(resetPasswordSchema)) body: ResetPasswordInput,
    @Req() request: Request,
  ): Promise<void> {
    return this.auth.resetPassword(body, clientOf(request));
  }

  @Get('me')
  @PartialSession()
  me(@Auth() auth: AuthContext): Promise<Me> {
    return this.auth.me(auth);
  }

  /** `tenantId` yalnızca seçimdir; üyelik veritabanından doğrulanıp oturuma yazılır. */
  @Post('active-tenant')
  @SignedIn()
  @HttpCode(204)
  selectTenant(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(activeTenantSchema)) body: { tenantId: string },
  ): Promise<void> {
    return this.sessions.selectTenant(auth, body.tenantId);
  }

  @Get('sessions')
  @SignedIn()
  async listSessions(@Auth() auth: AuthContext): Promise<SessionList> {
    return { data: await this.sessions.list(auth) };
  }

  @Delete('sessions/:sessionId')
  @SignedIn()
  @HttpCode(204)
  revokeSession(
    @Auth() auth: AuthContext,
    @Param('sessionId', UuidParamPipe) sessionId: string,
  ): Promise<void> {
    return this.sessions.revoke(auth, sessionId);
  }

  @Post('mfa/setup')
  @PartialSession()
  @HttpCode(200)
  setupMfa(@Auth() auth: AuthContext): Promise<MfaSetup> {
    return this.mfa.setup(auth);
  }

  @Post('mfa/enable')
  @PartialSession()
  @HttpCode(200)
  async enableMfa(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(mfaEnableSchema)) body: { code: string },
    @Res({ passthrough: true }) response: Response,
  ): Promise<RecoveryCodes> {
    const { session, recoveryCodes } = await this.mfa.enable(auth, body.code);
    this.sessions.writeCookie(response, session);
    return { recoveryCodes };
  }

  @Post('mfa/verify')
  @PartialSession()
  @HttpCode(200)
  async verifyMfa(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(mfaVerifySchema)) body: MfaVerifyInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respond(response, await this.mfa.verify(auth, body));
  }

  @Post('mfa/disable')
  @SignedIn()
  @HttpCode(200)
  async disableMfa(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(mfaDisableSchema)) body: MfaDisableInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.respond(response, await this.mfa.disable(auth, body, clientOf(request)));
  }
}
