import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import type { EInvoiceSubmission, SendEInvoiceInput } from '@on-muhasebe/shared';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  counterparties,
  einvoiceEvents,
  einvoiceSubmissions,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { MetricsService } from '../../infrastructure/redis/metrics.service';
import { DocumentService } from '../document';
import { EInvoiceProviders } from './einvoice.providers';
import type { EInvoiceDraft } from './providers/provider';

type Row = typeof einvoiceSubmissions.$inferSelect;
const MAX_LISTED = 50;

const notReady = (issue: string, message: string) =>
  new AppException(422, 'EINVOICE_NOT_READY', message, [{ field: 'documentId', issue }]);

/**
 * Onaylı satış faturasını entegratöre verir. Kayıt gönderimden önce yazılır ve kimliği ETTN'dir:
 * yanıt kaybolursa aynı belge aynı numarayla yeniden gönderilir (ADR-013).
 */
@Injectable()
export class EInvoiceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly documents: DocumentService,
    private readonly providers: EInvoiceProviders,
    private readonly metrics: MetricsService,
  ) {}

  async list(scope: CompanyScope): Promise<{ data: EInvoiceSubmission[] }> {
    return this.database.withTenantContext(scope, async (tx) => ({
      data: (
        await tx
          .select()
          .from(einvoiceSubmissions)
          .where(this.own(scope))
          .orderBy(desc(einvoiceSubmissions.createdAt))
          .limit(MAX_LISTED)
      ).map(present),
    }));
  }

  /** Gönderimi kaydeder. Teslimi doğrulanmamış eski kayıt varsa onu, aynı ETTN ile döner. */
  async register(
    tx: Transaction,
    scope: CompanyScope,
    { documentId, kind }: SendEInvoiceInput,
  ): Promise<{ id: string }> {
    const provider = this.providers.current;
    const [existing] = await tx
      .select()
      .from(einvoiceSubmissions)
      .where(
        and(
          this.own(scope),
          eq(einvoiceSubmissions.documentId, documentId),
          ne(einvoiceSubmissions.status, 'REJECTED'),
        ),
      );
    if (existing && (existing.status !== 'QUEUED' || existing.kind !== kind)) {
      throw new AppException(409, 'EINVOICE_ALREADY_SENT', 'Bu fatura zaten gönderilmiş.');
    }
    if (existing) {
      this.audit.markHandled();
      return { id: existing.id };
    }
    const id = crypto.randomUUID();
    await this.draft(tx, scope, { id, documentId, kind });
    const [row] = await tx
      .insert(einvoiceSubmissions)
      .values({
        id,
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        documentId,
        provider: provider.name,
        kind,
        createdBy: scope.userId,
      })
      .onConflictDoNothing()
      .returning({ id: einvoiceSubmissions.id });
    if (!row) {
      throw new AppException(409, 'EINVOICE_ALREADY_SENT', 'Bu fatura zaten gönderilmiş.');
    }
    await this.record(tx, scope, 'einvoice.registered', id, { documentId, kind });
    return row;
  }

  /** Transaction dışında çalışır; dış servis beklenirken veritabanı kilidi tutulmaz. */
  async deliver(scope: CompanyScope, id: string): Promise<EInvoiceSubmission> {
    const { row, invoice } = await this.database.withTenantContext(scope, async (tx) => {
      const found = await this.find(tx, scope, id);
      return {
        row: found,
        invoice: found.status === 'QUEUED' ? await this.draft(tx, scope, found) : null,
      };
    });
    if (!invoice) return present(row);
    await this.providers.current.send(invoice);
    return this.database.withTenantContext(scope, async (tx) => {
      // Bildirim yanıttan önce gelmiş olabilir; ilerlemiş durum geri alınmaz.
      const updated = await tx
        .update(einvoiceSubmissions)
        .set({ status: 'SENT' })
        .where(
          and(
            this.own(scope),
            eq(einvoiceSubmissions.id, id),
            eq(einvoiceSubmissions.status, 'QUEUED'),
          ),
        )
        .returning({ id: einvoiceSubmissions.id });
      if (updated.length > 0) await this.record(tx, scope, 'einvoice.sent', id, {});
      return present(await this.find(tx, scope, id));
    });
  }

  async receive(providerName: string, body: unknown, headers: IncomingHttpHeaders): Promise<void> {
    this.audit.markHandled();
    const provider = this.providers.named(providerName);
    const event = Buffer.isBuffer(body) ? provider.readWebhook(body, headers) : 'invalid';
    if (event === 'invalid') {
      this.metrics.count('rejectedWebhooks');
      throw new AppException(401, 'WEBHOOK_SIGNATURE_INVALID', 'Bildirim imzası geçersiz.');
    }
    if (event === 'ignored') return;
    await this.database.withContext({ lookupEinvoiceId: event.ettn }, async (tx) => {
      const [found] = await tx
        .select()
        .from(einvoiceSubmissions)
        .where(
          and(
            eq(einvoiceSubmissions.id, event.ettn),
            eq(einvoiceSubmissions.provider, provider.name),
          ),
        );
      if (!found) throw notFound();
      const own = { tenantId: found.tenantId, companyId: found.companyId };
      await setContext(tx, own);
      const mine = and(
        eq(einvoiceSubmissions.tenantId, own.tenantId),
        eq(einvoiceSubmissions.companyId, own.companyId),
        eq(einvoiceSubmissions.id, found.id),
      );
      const [current] = await tx.select().from(einvoiceSubmissions).where(mine).for('update');
      const { status, eventRef, failureCode } = event;
      const recorded = await tx
        .insert(einvoiceEvents)
        .values({ ...own, submissionId: found.id, eventRef, status })
        .onConflictDoNothing()
        .returning({ id: einvoiceEvents.id });
      if (!current || recorded.length === 0) return;
      // Sırası karışan bildirim sonucu değiştiremez.
      const applied =
        current.status === 'QUEUED' || (current.status === 'SENT' && status !== 'SENT');
      if (applied) {
        await tx
          .update(einvoiceSubmissions)
          .set({ status, failureCode: status === 'REJECTED' ? failureCode : null })
          .where(mine);
      }
      await this.audit.record(tx, {
        action: `einvoice.${status.toLowerCase()}`,
        entityType: 'einvoice_submission',
        entityId: found.id,
        ...own,
        after: { applied, failureCode },
      });
    });
  }

  private async draft(
    tx: Transaction,
    scope: CompanyScope,
    { id, documentId, kind }: Pick<Row, 'id' | 'documentId' | 'kind'>,
  ): Promise<EInvoiceDraft> {
    const document = await this.documents.find(tx, scope, documentId);
    const { direction, documentType, documentNo, status, counterpartyId } = document;
    if (direction !== 'OUTGOING' || documentType !== 'INVOICE' || status !== 'POSTED') {
      throw notReady('NOT_POSTED_SALE', 'Yalnızca onaylı satış faturası gönderilebilir.');
    }
    const [seller] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
    const [buyer] = await tx
      .select()
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
          inArray(counterparties.id, counterpartyId ? [counterpartyId] : []),
        ),
      );
    if (!seller?.taxNumber || !buyer?.taxNumber || !documentNo) {
      throw notReady(
        'TAX_NUMBER_REQUIRED',
        'Şirketin ve müşterinin vergi numarası kayıtlı olmalı.',
      );
    }
    return {
      ettn: id,
      kind,
      documentNo,
      issueDate: document.documentDate,
      dueDate: document.dueDate,
      currency: document.currency,
      exchangeRate: document.exchangeRate,
      seller: { name: seller.legalName, taxNumber: seller.taxNumber, taxOffice: seller.taxOffice },
      buyer: { name: buyer.name, taxNumber: buyer.taxNumber, taxOffice: null },
      lines: document.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        netAmount: line.netAmount,
        vatRate: line.vatRate,
        vatAmount: line.vatAmount,
        vatExemptionReason: line.vatExemptionReason,
      })),
      netTotal: document.netTotal,
      vatTotal: document.vatTotal,
      payableTotal: document.payableTotal,
    };
  }

  private async find(tx: Transaction, scope: CompanyScope, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(einvoiceSubmissions)
      .where(and(this.own(scope), eq(einvoiceSubmissions.id, id)));
    if (!row) throw notFound();
    return row;
  }

  private own(scope: CompanyScope) {
    return and(
      eq(einvoiceSubmissions.tenantId, scope.tenantId),
      eq(einvoiceSubmissions.companyId, scope.companyId),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      entityType: 'einvoice_submission',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}

const present = ({
  id,
  documentId,
  kind,
  status,
  failureCode,
  createdAt,
}: Row): EInvoiceSubmission => ({
  id,
  documentId,
  kind,
  status,
  failureCode,
  createdAt: createdAt.toISOString(),
});
