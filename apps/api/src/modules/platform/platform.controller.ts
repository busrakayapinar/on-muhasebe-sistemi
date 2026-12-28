import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type EnteredSupport,
  mfaEnableSchema,
  PLAN_CODES,
  type PlanCode,
  type PlatformOverview,
  type PlatformPlan,
  type PlatformSupportList,
  type PlatformTenantList,
  type PlatformTenantQuery,
  platformTenantQuerySchema,
  requestAccessSchema,
  type TenantFeaturesInput,
  tenantFeaturesSchema,
  type TenantStatusInput,
  tenantStatusSchema,
  type UpdatePlanInput,
  updatePlanSchema,
} from '@on-muhasebe/shared';
import type { Response } from 'express';
import {
  Auth,
  type AuthContext,
  PlatformAdmin,
  SignedIn,
} from '../../common/access/access.decorator';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { notFound } from '../../common/errors/app.exception';
import { MfaService, SessionService } from '../auth';
import { PlatformService } from './platform.service';
import { SupportService } from './support.service';

/**
 * Yalnızca platform yöneticisi. Idempotency anahtarı tenant kapsamlı olduğundan burada yoktur;
 * her yazma ucu tekrarlandığında aynı sonuca varır veya durum hatası alır.
 */
@ApiTags('platform')
@Controller('platform')
@PlatformAdmin()
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly support: SupportService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
  ) {}

  /** Paneli açar: normal oturuma ek olarak yeni bir doğrulama kodu ister. */
  @Post('session')
  @SignedIn()
  @HttpCode(204)
  async open(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(mfaEnableSchema)) body: { code: string },
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.sessions.writeCookie(response, await this.mfa.openPlatform(auth, body.code));
  }

  @Get('overview')
  overview(@Auth() auth: AuthContext): Promise<PlatformOverview> {
    return this.platform.overview(auth);
  }

  @Get('tenants')
  tenants(
    @Auth() auth: AuthContext,
    @Query(new ZodPipe(platformTenantQuerySchema)) query: PlatformTenantQuery,
  ): Promise<PlatformTenantList> {
    return this.platform.tenants(auth, query);
  }

  @Patch('tenants/:id/status')
  @HttpCode(204)
  changeStatus(
    @Auth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(tenantStatusSchema)) body: TenantStatusInput,
  ): Promise<void> {
    return this.platform.changeStatus(auth, id, body);
  }

  @Patch('tenants/:id/features')
  @HttpCode(204)
  changeFeatures(
    @Auth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(tenantFeaturesSchema)) body: TenantFeaturesInput,
  ): Promise<void> {
    return this.platform.changeFeatures(auth, id, body);
  }

  @Get('plans')
  async plans(@Auth() auth: AuthContext): Promise<{ data: PlatformPlan[] }> {
    return { data: await this.platform.plans(auth) };
  }

  @Patch('plans/:code')
  updatePlan(
    @Auth() auth: AuthContext,
    @Param('code') code: string,
    @Body(new ZodPipe(updatePlanSchema)) body: UpdatePlanInput,
  ): Promise<PlatformPlan> {
    if (!(PLAN_CODES as readonly string[]).includes(code)) throw notFound();
    return this.platform.updatePlan(auth, code as PlanCode, body);
  }

  @Get('support-requests')
  supportRequests(@Auth() auth: AuthContext): Promise<PlatformSupportList> {
    return this.support.listForPlatform(auth);
  }

  @Post('support-requests/:id/request-access')
  @HttpCode(204)
  requestAccess(
    @Auth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(requestAccessSchema)) body: { reason: string },
  ): Promise<void> {
    return this.support.requestAccess(auth, id, body.reason);
  }

  @Post('support-requests/:id/enter')
  @HttpCode(200)
  enter(
    @Auth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<EnteredSupport> {
    return this.support.enter(auth, id);
  }

  /** Süresi dolmuş panelden de çıkılabilmeli. */
  @Post('support-access/leave')
  @SignedIn()
  @HttpCode(204)
  leave(@Auth() auth: AuthContext): Promise<void> {
    return this.support.leave(auth);
  }
}
