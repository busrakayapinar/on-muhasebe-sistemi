import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AcceptInvitationInput,
  acceptInvitationSchema,
  type InvitationPreview,
  invitationTokenSchema,
} from '@on-muhasebe/shared';
import type { Request } from 'express';
import { Public } from '../../common/access/access.decorator';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { InvitationService } from './invitation.service';

/** Davet edilen kişinin henüz oturumu olmayabilir; yetki kanıtı e-postadaki token'dır. */
@ApiTags('auth')
@Controller('auth/invitations')
@Public()
export class InvitationController {
  constructor(private readonly invitations: InvitationService) {}

  /** Yalnızca okur; token URL'ye yazılmasın diye POST. */
  @Post('preview')
  @HttpCode(200)
  @AuditExempt()
  preview(
    @Body(new ZodPipe(invitationTokenSchema)) body: { token: string },
  ): Promise<InvitationPreview> {
    return this.invitations.preview(body.token);
  }

  @Post('accept')
  @HttpCode(204)
  accept(
    @Body(new ZodPipe(acceptInvitationSchema)) body: AcceptInvitationInput,
    @Req() request: Request,
  ): Promise<void> {
    return this.invitations.accept(body, { ip: request.ip ?? '' });
  }
}
