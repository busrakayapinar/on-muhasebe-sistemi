import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type DocumentFileType,
  hasPermission,
  type InboxAddress,
  type InboxAttachmentStatus,
  type InboxOverview,
  type InboxRejection,
  MAX_DOCUMENT_BYTES,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { SecretsService } from '../../common/crypto/secrets.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  documentFiles,
  inboxAddresses,
  inboxAttachments,
  inboxMessages,
  tenants,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { MetricsService } from '../../infrastructure/redis/metrics.service';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { detectFileType, DocumentFileService } from '../document';
import { type InboundMail, readMail } from './inbound-mail';
import { createAddressKey, formatAddress, readAddress } from './inbox-address';

const MAX_LISTED = 50;
const MAILS_PER_HOUR = 60;
/** E-posta imzasındaki logolar belge okuma hakkını tüketmesin. */
const MIN_IMAGE_BYTES = 10 * 1024;

type Stored = Awaited<ReturnType<DocumentFileService['store']>>;
interface Attachment {
  fileName: string;
  sha256: string;
  mimeType: DocumentFileType | null;
  sizeBytes: number;
  content: Buffer;
  rejection: InboxRejection | null;
}
interface Outcome {
  status: InboxAttachmentStatus;
  reason: InboxRejection | null;
  documentFileId: string | null;
}

/** Gelen e-postanın eklerini belge inceleme kuyruğuna alır. Deftere hiçbir şey yazmaz (ADR-013). */
@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);
  private readonly settings: { domain: string; secret: string } | null;

  constructor(
    config: ConfigService<Env, true>,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly secrets: SecretsService,
    private readonly limiter: RateLimiter,
    private readonly metrics: MetricsService,
    private readonly files: DocumentFileService,
  ) {
    const domain = config.get('INBOX_DOMAIN', { infer: true });
    const secret = config.get('INBOX_WEBHOOK_SECRET', { infer: true });
    this.settings = domain && secret ? { domain, secret } : null;
  }

  async overview(scope: CompanyScope): Promise<InboxOverview> {
    return this.database.withTenantContext(scope, async (tx) => {
      const canUpload = scope.role !== null && hasPermission(scope.role, 'document.upload');
      const [address] = canUpload
        ? await tx.select().from(inboxAddresses).where(this.active(scope))
        : [];
      const messages = await tx
        .select()
        .from(inboxMessages)
        .where(
          and(
            eq(inboxMessages.tenantId, scope.tenantId),
            eq(inboxMessages.companyId, scope.companyId),
          ),
        )
        .orderBy(desc(inboxMessages.receivedAt), desc(inboxMessages.id))
        .limit(MAX_LISTED);
      const attachments =
        messages.length === 0
          ? []
          : await tx
              .select()
              .from(inboxAttachments)
              .where(
                and(
                  eq(inboxAttachments.tenantId, scope.tenantId),
                  eq(inboxAttachments.companyId, scope.companyId),
                  inArray(
                    inboxAttachments.messageId,
                    messages.map(({ id }) => id),
                  ),
                ),
              )
              .orderBy(asc(inboxAttachments.position));
      return {
        enabled: this.settings !== null,
        address: address && this.settings ? this.format(address.addressKey) : null,
        messages: messages.map(({ id, sender, subject, receivedAt }) => ({
          id,
          sender,
          subject,
          receivedAt: receivedAt.toISOString(),
          attachments: attachments
            .filter(({ messageId }) => messageId === id)
            .map(({ fileName, status, reason, documentFileId }) => ({
              fileName,
              status,
              reason,
              documentFileId,
            })),
        })),
      };
    });
  }

  /** Adresi oluşturur veya yeniler; yenilenince eski adrese gelen e-posta kabul edilmez. */
  async renewAddress(tx: Transaction, scope: CompanyScope): Promise<InboxAddress> {
    if (!this.settings) {
      throw new AppException(503, 'INBOX_DISABLED', 'E-posta ile belge toplama açık değil.');
    }
    // Eş zamanlı iki yenileme sıraya girer.
    await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)))
      .for('no key update');
    const revoked = await tx
      .update(inboxAddresses)
      .set({ revokedAt: new Date() })
      .where(this.active(scope))
      .returning({ id: inboxAddresses.id });
    const addressKey = createAddressKey();
    const [row] = await tx
      .insert(inboxAddresses)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        addressKey,
        createdBy: scope.userId,
      })
      .returning({ id: inboxAddresses.id });
    if (!row) throw new Error('Gelen e-posta adresi oluşturulamadı');
    // Adresi bilen belge gönderebilir; denetim izine yazılmaz.
    await this.audit.record(tx, {
      action: revoked.length > 0 ? 'inbox_address.renewed' : 'inbox_address.created',
      entityType: 'inbox_address',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
    });
    return { address: this.format(addressKey) };
  }

  async receive(body: unknown, headers: Record<string, unknown>): Promise<void> {
    this.audit.markHandled();
    if (!this.settings) throw notFound();
    const mail = readMail(this.settings.secret, body, headers);
    if (mail === 'invalid') {
      this.metrics.count('rejectedWebhooks');
      throw new AppException(401, 'WEBHOOK_SIGNATURE_INVALID', 'Bildirim imzası geçersiz.');
    }
    const target = await this.resolve(mail.recipient);
    if (!target) {
      // Hata dönülse sağlayıcı aynı e-postayı boşuna yeniden denerdi.
      this.logger.warn('Geçersiz veya kapatılmış adrese e-posta geldi');
      return;
    }
    const { scope, addressId } = target;
    if (await this.seen(scope, mail.messageId)) return;
    await this.limiter.consume({
      name: 'inbox-mail',
      subject: scope.companyId,
      max: MAILS_PER_HOUR,
      windowSeconds: 60 * 60,
    });
    await this.process(scope, addressId, mail);
  }

  private async process(scope: CompanyScope, addressId: string, mail: InboundMail): Promise<void> {
    const attachments = mail.attachments.map(inspect);
    const known = await this.knownFiles(scope, attachments);
    // Depoya yazma transaction dışındadır; aynı içerik tek kez yazılır.
    const stored = new Map<string, Stored>();
    const used = new Set<string>();
    let extractions: string[] = [];
    try {
      for (const { sha256, content, mimeType, rejection } of attachments) {
        if (rejection || !mimeType || known.has(sha256) || stored.has(sha256)) continue;
        stored.set(sha256, await this.files.store(scope, content, mimeType));
      }
      extractions = await this.database.withTenantContext(scope, (tx) =>
        this.save(tx, scope, addressId, mail, { attachments, known, stored, used }),
      );
    } finally {
      const unused = [...stored.values()].filter(({ id }) => !used.has(id));
      await Promise.all(unused.map((file) => this.files.discardStored(file)));
    }
    for (const id of extractions) await this.files.enqueue(scope, id);
  }

  private async save(
    tx: Transaction,
    scope: CompanyScope,
    addressId: string,
    mail: InboundMail,
    files: {
      attachments: Attachment[];
      known: Map<string, string>;
      stored: Map<string, Stored>;
      used: Set<string>;
    },
  ): Promise<string[]> {
    const own = { tenantId: scope.tenantId, companyId: scope.companyId };
    const [message] = await tx
      .insert(inboxMessages)
      .values({
        ...own,
        addressId,
        messageRef: mail.messageId,
        sender: mail.sender,
        subject: mail.subject,
      })
      .onConflictDoNothing()
      .returning({ id: inboxMessages.id });
    // Aynı bildirimin eş zamanlı ikincisi.
    if (!message) return [];
    const done = new Map(files.known);
    const accepted: { extractionId: string; fileId: string }[] = [];
    for (const [position, item] of files.attachments.entries()) {
      const outcome = await this.accept(tx, scope, item, done, files.stored.get(item.sha256));
      if (outcome.extractionId && outcome.documentFileId) {
        accepted.push({ extractionId: outcome.extractionId, fileId: outcome.documentFileId });
      }
      await tx.insert(inboxAttachments).values({
        ...own,
        messageId: message.id,
        position,
        fileName: item.fileName,
        status: outcome.status,
        reason: outcome.reason,
        documentFileId: outcome.documentFileId,
      });
    }
    await this.audit.record(tx, {
      action: 'inbox.message_received',
      entityType: 'inbox_message',
      entityId: message.id,
      ...own,
      after: { attachments: files.attachments.length, accepted: accepted.length },
    });
    accepted.forEach(({ fileId }) => files.used.add(fileId));
    return accepted.map(({ extractionId }) => extractionId);
  }

  private async accept(
    tx: Transaction,
    scope: CompanyScope,
    { fileName, sha256, mimeType, sizeBytes, rejection }: Attachment,
    done: Map<string, string>,
    file: Stored | undefined,
  ): Promise<Outcome & { extractionId?: string | null }> {
    const rejected = (reason: InboxRejection): Outcome => ({
      status: 'REJECTED',
      reason,
      documentFileId: null,
    });
    if (rejection) return rejected(rejection);
    const existing = done.get(sha256);
    if (existing) return { status: 'DUPLICATE', reason: null, documentFileId: existing };
    if (!file || !mimeType) return rejected('INVALID_TYPE');
    try {
      // İç transaction: kota dolduysa yalnızca bu ek geri alınır, e-posta yine listelenir.
      const { extractionId } = await tx.transaction((inner) =>
        this.files.acceptStored(inner, scope, file, { fileName, mimeType, sizeBytes }),
      );
      done.set(sha256, file.id);
      return { status: 'ACCEPTED', reason: null, documentFileId: file.id, extractionId };
    } catch (error) {
      if (error instanceof AppException && error.code === 'QUOTA_EXCEEDED') {
        return rejected('QUOTA_EXCEEDED');
      }
      throw error;
    }
  }

  /** Şirketi yalnızca imzası doğru ve kapatılmamış adres belirler; istemcinin beyanı değil. */
  private async resolve(recipient: string) {
    const key = this.settings && readAddress(this.sign, recipient, this.settings.domain);
    if (!key) return null;
    const [address] = await this.database.withContext({ lookupInboxKey: key }, (tx) =>
      tx.select().from(inboxAddresses).where(eq(inboxAddresses.addressKey, key)),
    );
    if (!address) return null;
    const { tenantId, companyId, createdBy: userId } = address;
    const [company] = await this.database.withTenantContext({ tenantId, companyId, userId }, (tx) =>
      tx
        .select({ baseCurrency: companies.baseCurrency })
        .from(companies)
        .innerJoin(tenants, eq(tenants.id, companies.tenantId))
        .where(
          and(
            eq(companies.tenantId, tenantId),
            eq(companies.id, companyId),
            eq(tenants.status, 'ACTIVE'),
            sql`NOT ('inbox' = ANY(${tenants.disabledFeatures}))`,
          ),
        ),
    );
    if (!company) return null;
    const scope: CompanyScope = { tenantId, companyId, userId, role: null, ...company };
    return { scope, addressId: address.id };
  }

  private async seen(scope: CompanyScope, messageRef: string): Promise<boolean> {
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({ id: inboxMessages.id })
        .from(inboxMessages)
        .where(
          and(
            eq(inboxMessages.tenantId, scope.tenantId),
            eq(inboxMessages.companyId, scope.companyId),
            eq(inboxMessages.messageRef, messageRef),
          ),
        ),
    );
    return rows.length > 0;
  }

  /** Aynı içerik daha önce yüklendiyse yeniden okunmaz. */
  private async knownFiles(
    scope: CompanyScope,
    attachments: Attachment[],
  ): Promise<Map<string, string>> {
    if (attachments.length === 0) return new Map();
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({ id: documentFiles.id, sha256: documentFiles.sha256Hash })
        .from(documentFiles)
        .where(
          and(
            eq(documentFiles.tenantId, scope.tenantId),
            eq(documentFiles.companyId, scope.companyId),
            eq(documentFiles.scanStatus, 'VERIFIED'),
            inArray(
              documentFiles.sha256Hash,
              attachments.map(({ sha256 }) => sha256),
            ),
          ),
        ),
    );
    return new Map(rows.flatMap(({ id, sha256 }) => (sha256 ? [[sha256, id] as const] : [])));
  }

  private readonly sign = (value: string) => this.secrets.keyedHash(value);

  private format(key: string): string {
    return formatAddress(this.sign, key, this.settings?.domain ?? '');
  }

  private active(scope: CompanyScope) {
    return and(
      eq(inboxAddresses.tenantId, scope.tenantId),
      eq(inboxAddresses.companyId, scope.companyId),
      isNull(inboxAddresses.revokedAt),
    );
  }
}

function inspect({ fileName, contentBase64 }: InboundMail['attachments'][number]): Attachment {
  const content = Buffer.from(contentBase64, 'base64');
  const mimeType = detectFileType(content);
  const image = mimeType !== null && mimeType !== 'application/pdf';
  let rejection: InboxRejection | null = null;
  if (!mimeType) rejection = 'INVALID_TYPE';
  else if (content.length > MAX_DOCUMENT_BYTES) rejection = 'TOO_LARGE';
  else if (image && content.length < MIN_IMAGE_BYTES) rejection = 'TOO_SMALL';
  return {
    fileName: fileName || 'ek',
    sha256: createHash('sha256').update(content).digest('hex'),
    mimeType,
    sizeBytes: content.length,
    content,
    rejection,
  };
}
