import type { PrintDocumentRequest, PrintJobDescriptor, PrintProfile, SaleReceiptPayload } from '../../shared/types/ipc.js';
import {
  buildArchiveDocumentA4,
  buildArchiveDocumentThermal,
  buildArchiveOverviewA4,
  buildArchiveOverviewThermal,
  buildBarcodeSheetA4,
  buildBarcodeSheetThermal,
  buildDrawerSettlementA4,
  buildDrawerSettlementThermal,
  buildPerfumeLabelA4,
  buildPerfumeLabelThermal,
  buildPurchaseA4,
  buildPurchaseThermal,
  buildRepairA4,
  buildRepairThermal,
  buildSaleA4,
  buildSaleThermal,
  buildSupplierStatementA4,
  buildSupplierStatementThermal,
  buildWalletTransferA4,
  buildWalletTransferThermal,
  normalizeSalePayload
} from './print/builders.js';
import { documentTypeLabel, getPrintConfig, isA4, profileTemplate, resolveProfile, thermalWidth } from './print/shared.js';

export class PrintService {
  async buildSaleReceipt(profile: PrintProfile, rawPayload: SaleReceiptPayload): Promise<PrintJobDescriptor> {
    const payload = normalizeSalePayload(rawPayload);
    const html = isA4(profile) ? await buildSaleA4(payload) : await buildSaleThermal(payload, thermalWidth(profile));
    return { profile, template: profileTemplate(profile), payload, html };
  }

  async buildDocument(input: PrintDocumentRequest) {
    switch (input.kind) {
      case 'sale-receipt': {
        const profile = resolveProfile('sale-receipt', input.profile);
        const job = await this.buildSaleReceipt(profile, input.payload);
        return { title: input.title || `فاتورة ${job.payload.invoiceNo}`, html: job.html, profile, template: job.template };
      }
      case 'purchase-invoice': {
        const profile = resolveProfile('purchase-invoice');
        const html = isA4(profile) ? buildPurchaseA4(input.payload) : buildPurchaseThermal(input.payload, thermalWidth(profile));
        return { title: input.title || `فاتورة شراء ${input.payload.header.docNo}`, html, profile, template: profileTemplate(profile) };
      }
      case 'supplier-statement': {
        const profile = resolveProfile('supplier-statement');
        const html = isA4(profile) ? buildSupplierStatementA4(input.payload) : buildSupplierStatementThermal(input.payload, thermalWidth(profile));
        return { title: input.title || `كشف حساب ${input.payload.supplier.name}`, html, profile, template: profileTemplate(profile) };
      }
      case 'archive-document': {
        const profile = resolveProfile('archive-document');
        const html = isA4(profile)
          ? buildArchiveDocumentA4(input.payload.docType, input.payload.detail)
          : buildArchiveDocumentThermal(input.payload.docType, input.payload.detail, thermalWidth(profile));
        return { title: input.title || `${documentTypeLabel(input.payload.docType)} ${input.payload.detail.header?.docNo || ''}`.trim(), html, profile, template: profileTemplate(profile) };
      }
      case 'archive-overview': {
        const profile = resolveProfile('archive-overview');
        const html = isA4(profile)
          ? buildArchiveOverviewA4(input.payload.documents)
          : buildArchiveOverviewThermal(input.payload.documents, thermalWidth(profile));
        return { title: input.title || 'أرشيف المستندات', html, profile, template: profileTemplate(profile) };
      }
      case 'barcode-sheet': {
        const profile = resolveProfile('barcode-sheet', input.payload.paperType === 'A4' ? 'A4' : undefined, input.payload.paperType);
        const html = isA4(profile) ? buildBarcodeSheetA4(input.payload) : buildBarcodeSheetThermal(input.payload, thermalWidth(profile));
        return { title: input.title || 'ملصقات الباركود', html, profile, template: profileTemplate(profile) };
      }
      case 'perfume-label': {
        const profile = resolveProfile('perfume-label');
        const html = isA4(profile) ? buildPerfumeLabelA4(input.payload) : buildPerfumeLabelThermal(input.payload, thermalWidth(profile));
        return { title: input.title || `ليبل ${input.payload.perfumeName}`, html, profile, template: profileTemplate(profile) };
      }
      case 'repair-order': {
        const profile = resolveProfile('repair-order', input.profile);
        const html = isA4(profile) ? await buildRepairA4(input.payload) : await buildRepairThermal(input.payload, thermalWidth(profile));
        return { title: input.title || `استلام صيانة ${input.payload.repairNo}`, html, profile, template: profileTemplate(profile) };
      }
      case 'wallet-transfer': {
        const profile = resolveProfile('wallet-transfer', input.profile);
        const html = isA4(profile) ? buildWalletTransferA4(input.payload) : buildWalletTransferThermal(input.payload, thermalWidth(profile));
        return { title: input.title || 'إيصال تحويل محفظة', html, profile, template: profileTemplate(profile) };
      }
      case 'drawer-settlement': {
        const profile = resolveProfile('drawer-settlement', input.profile);
        const html = isA4(profile) ? buildDrawerSettlementA4(input.payload) : buildDrawerSettlementThermal(input.payload, thermalWidth(profile));
        return { title: input.title || 'إيصال تسوية درج', html, profile, template: profileTemplate(profile) };
      }
      default:
        throw new Error('نوع مستند الطباعة غير مدعوم');
    }
  }

  getPrintConfig() {
    return getPrintConfig();
  }
}
