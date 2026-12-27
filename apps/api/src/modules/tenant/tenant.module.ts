import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting';
import { AuthModule } from '../auth';
import { BillingModule } from '../billing';
import { CompanyAccess } from './company-access';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { InvitationController } from './invitation.controller';
import { InvitationService } from './invitation.service';
import { MemberController } from './member.controller';
import { MemberService } from './member.service';
import { PermissionGuard } from './permission.guard';
import { TenantMembershipGuard } from './tenant-membership.guard';

@Module({
  imports: [AccountingModule, AuthModule, BillingModule],
  controllers: [CompanyController, InvitationController, MemberController],
  providers: [
    CompanyAccess,
    CompanyService,
    InvitationService,
    MemberService,
    PermissionGuard,
    TenantMembershipGuard,
  ],
  exports: [CompanyAccess, PermissionGuard, TenantMembershipGuard],
})
export class TenantModule {}
