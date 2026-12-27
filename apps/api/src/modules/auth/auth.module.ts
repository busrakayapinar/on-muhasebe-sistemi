import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthMails } from './auth.mails';
import { AuthService } from './auth.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

@Module({
  controllers: [AuthController],
  providers: [AuthGuard, AuthMails, AuthService, MfaService, PasswordService, SessionService],
  exports: [AuthGuard, AuthService, MfaService, PasswordService, SessionService],
})
export class AuthModule {}
