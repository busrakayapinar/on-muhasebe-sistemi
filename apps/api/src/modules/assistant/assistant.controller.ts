import { Body, Controller, HttpCode, Post, Query } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  type AnswerSources,
  type AssistantIntentInput,
  assistantIntentSchema,
  type AssistantQuestion,
  assistantQuestionSchema,
  type AssistantReply,
  type Transcript,
  type TranscriptQuery,
  transcriptQuerySchema,
} from '@on-muhasebe/shared';
import { RequireFeature, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { AppException } from '../../common/errors/app.exception';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { AnswerService } from '../reporting';
import { AssistantService } from './assistant.service';
import { SpeechClient } from './speech.client';

const WINDOW_SECONDS = 900;
const MAX_QUESTIONS = 150;
const MAX_RECORDINGS = 40;

/**
 * Bütün uçlar yalnızca okur. POST olmalarının nedeni, sorunun ve cari kimliğinin adres satırına
 * ve erişim kayıtlarına düşmemesidir. Soru ve ses saklanmaz.
 */
@ApiTags('assistant')
@Controller('companies/:companyId/assistant')
@RequireFeature('assistant')
export class AssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly answers: AnswerService,
    private readonly speech: SpeechClient,
    private readonly limiter: RateLimiter,
  ) {}

  @Post('ask')
  @RequirePermission('assistant.query')
  @AuditExempt()
  @HttpCode(200)
  async ask(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(assistantQuestionSchema)) body: AssistantQuestion,
  ): Promise<AssistantReply> {
    await this.limit(scope, 'assistant', MAX_QUESTIONS);
    return this.assistant.ask(scope, body);
  }

  @Post('run')
  @RequirePermission('assistant.query')
  @AuditExempt()
  @HttpCode(200)
  async run(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(assistantIntentSchema)) body: AssistantIntentInput,
  ): Promise<AssistantReply> {
    await this.limit(scope, 'assistant', MAX_QUESTIONS);
    return this.assistant.run(scope, body);
  }

  @Post('sources')
  @RequirePermission('assistant.query')
  @AuditExempt()
  @HttpCode(200)
  async sources(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(assistantIntentSchema)) body: AssistantIntentInput,
  ): Promise<AnswerSources> {
    await this.limit(scope, 'assistant', MAX_QUESTIONS);
    return this.answers.sources(scope, body.intent);
  }

  /** Gövde ham sestir (configure-app); geçici dosya kullanan form ayrıştırıcısından geçmez. */
  @Post('transcribe')
  @RequirePermission('assistant.query')
  @AuditExempt()
  @HttpCode(200)
  @ApiConsumes('audio/webm', 'audio/mp4', 'audio/ogg')
  async transcribe(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(transcriptQuerySchema)) { locale }: TranscriptQuery,
    @Body() audio: unknown,
  ): Promise<Transcript> {
    if (!Buffer.isBuffer(audio)) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Ses kaydı gönderilmedi.', [
        { field: 'audio', issue: 'REQUIRED' },
      ]);
    }
    await this.limit(scope, 'speech', MAX_RECORDINGS);
    return this.speech.transcribe(audio, locale);
  }

  private limit({ userId }: CompanyScope, name: string, max: number): Promise<void> {
    return this.limiter.consume({ name, subject: userId, max, windowSeconds: WINDOW_SECONDS });
  }
}
