import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { db } from "../db/database.js";
import { QueryService } from "./query.service.js";
import { PermissionService } from './permission.service.js';
import {
  getCustomerBalanceDescription,
  getCustomerBalanceHeadline,
  getCustomerLedgerDisplayTitle,
  getCustomerLedgerReferenceDescription,
} from '../../shared/finance/customer-ledger.js';
import {
  getSupplierBalanceDescription,
  getSupplierBalanceHeadline,
  getSupplierLedgerDisplayTitle,
  getSupplierLedgerReferenceDescription,
} from '../../shared/finance/supplier-ledger.js';
import type { ArchiveDocumentDetail, ArchiveDocumentLine, ArchiveDocumentPayment, FinanceOverview, FinancialConsistencyReview, PerfumeOverview, ReportsOverview, ServiceMachinesReportFilters, ServiceMachinesReportPayload, StockCountSessionDetail, WalletTransferSettlementFilters, WalletTransferSettlementPayload } from "../../shared/types/ipc.js";

type DocumentPayload = {
  title: string;
  fileName: string;
  html: string;
};

type GeneratedPdf = {
  title: string;
  fileName: string;
  filePath: string;
};

type PuppeteerModule = {
  launch: (input: { headless: boolean; args: string[] }) => Promise<{
    newPage: () => Promise<{
      setContent: (html: string, input: { waitUntil: string }) => Promise<void>;
      emulateMediaType: (type: string) => Promise<void>;
      pdf: (input: { path: string; format: string; printBackground: boolean; displayHeaderFooter: boolean }) => Promise<void>;
    }>;
    close: () => Promise<void>;
  }>;
};

type SettingsJsonRow = { valueJson?: string } | undefined;
type StatementLedgerRow = { createdAt: string; entryType: string; amount: number; balanceAfter: number; refType?: string | null };
type CustomerStatementPayload = {
  customer?: { name?: string; code?: string; balance?: number; loyaltyPoints?: number };
  ledger: StatementLedgerRow[];
  sales: Array<{ invoiceNo?: string; total?: number; createdAt: string }>;
  stats?: { salesCount?: number; salesTotal?: number };
};
type SupplierStatementPayload = {
  supplier?: { name?: string; code?: string; balance?: number };
  ledger: StatementLedgerRow[];
};
type ReportPeriodFilters = { from?: string; to?: string };

function money(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(Number(value || 0));
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value: string | null | undefined) {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleString('ar-EG');
  } catch {
    return String(value);
  }
}

function formatReportPeriodLabel(filters?: ReportPeriodFilters) {
  if (!filters?.from || !filters?.to) return 'كل البيانات المتاحة';
  return `من ${escapeHtml(formatDate(filters.from))} إلى ${escapeHtml(formatDate(filters.to))}`;
}

function toDataUri(filePath?: string | null) {
  if (!filePath) return '';
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) return '';
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ''
  if (!mime) return '';
  const data = fs.readFileSync(resolved);
  return `data:${mime};base64,${data.toString('base64')}`;
}



const require = createRequire(import.meta.url);


async function writeGeneratedFile(content: string, title: string, fileName: string) {
  const tempDir = path.join(os.tmpdir(), 'daman-pos-documents');
  fs.mkdirSync(tempDir, { recursive: true });
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-');
  const filePath = path.join(tempDir, `${Date.now()}-${crypto.randomUUID()}-${safeName}`);
  fs.writeFileSync(filePath, content, 'utf8');
  return { title, fileName, filePath };
}

function csvEscape(value: unknown) {
  const text = String(value ?? '');
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return '"' + text.replace(/"/g, '""') + '"';
  }
  return text;
}

async function renderPdf(html: string, title: string, fileName: string) {
  const tempDir = path.join(os.tmpdir(), 'daman-pos-documents');
  fs.mkdirSync(tempDir, { recursive: true });
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-');
  const pdfPath = path.join(tempDir, `${Date.now()}-${crypto.randomUUID()}-${safeName}`);
  let puppeteer: PuppeteerModule;
  try {
    puppeteer = require('puppeteer');
  } catch (error) {
    throw new Error('تعذر تحميل محرك PDF. تأكد من تثبيت puppeteer.');
  }

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    await page.emulateMediaType('screen');
    await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, displayHeaderFooter: false });
    return { title, fileName, filePath: pdfPath };
  } finally {
    await browser.close();
  }
}

function companyProfile() {
  const generalRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'app.general'`).get() as SettingsJsonRow;
  const profileRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'company.profile'`).get() as SettingsJsonRow;
  const general = generalRow?.valueJson ? JSON.parse(generalRow.valueJson) : {};
  const profile = profileRow?.valueJson ? JSON.parse(profileRow.valueJson) : {};
  return {
    companyName: profile.companyName || general.companyName || 'DAMAN POS',
    branchName: profile.branchName || 'الفرع الرئيسي',
    phone: profile.phone || '',
    address: profile.address || '',
    logoPath: profile.logoPath || ''
  };
}

function baseLayout(title: string, body: string) {
  const profile = companyProfile();
  const logo = toDataUri(profile.logoPath);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; }
  .doc { width: 100%; }
  .header { display:flex; align-items:center; justify-content:space-between; gap:16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
  .brand { display:flex; align-items:center; gap:12px; }
  .brand img { width:72px; height:72px; object-fit:contain; }
  .muted { color:#475569; font-size:12px; }
  .title { font-size:22px; font-weight:700; }
  .grid { display:grid; grid-template-columns: repeat(2, 1fr); gap: 10px 18px; margin-bottom: 16px; }
  .card { border:1px solid #cbd5e1; border-radius:10px; padding:10px; }
  table { width:100%; border-collapse:collapse; margin: 12px 0; }
  th, td { border:1px solid #cbd5e1; padding:8px; text-align:right; font-size:12px; }
  th { background:#e2e8f0; }
  .totals { width: 320px; margin-inline-start:auto; }
  .totals td:first-child { background:#f8fafc; font-weight:700; }
  .footer { margin-top: 20px; font-size: 12px; color:#475569; display:flex; justify-content:space-between; }
  .pill { display:inline-block; padding:4px 10px; border-radius:999px; background:#dbeafe; font-size:12px; }
  .bundle-section:not(:last-of-type) { page-break-after: always; }
</style>
</head>
<body>
<div class="doc">
  <div class="header">
    <div class="brand">
      ${logo ? `<img src="${logo}" alt="logo" />` : ''}
      <div>
        <div class="title">${escapeHtml(profile.companyName)}</div>
        <div class="muted">${escapeHtml(profile.branchName)}${profile.phone ? ` • ${escapeHtml(profile.phone)}` : ''}</div>
        <div class="muted">${escapeHtml(profile.address)}</div>
      </div>
    </div>
    <div class="muted">مطوّر ومستخرج آليًا من النظام</div>
  </div>
  ${body}
</div>
</body>
</html>`;
}


function sectionCard(title: string, body: string) {
  return `<section class="bundle-section" style="margin-bottom: 20px;">
    <div class="pill">${escapeHtml(title)}</div>
    <div style="margin-top: 10px;">${body}</div>
  </section>`;
}

function renderArchiveDocumentBody(docType: string, entityId: string, details: ArchiveDocumentDetail) {
  const header = (details.header ?? { id: entityId, docNo: entityId, total: 0, status: 'posted', createdAt: new Date().toISOString(), partyName: '-' }) as NonNullable<ArchiveDocumentDetail['header']>;
  const lines = details.lines ?? [];
  const payments = details.payments ?? [];
  const typeMap: Record<string, string> = { sale: 'فاتورة بيع', purchase: 'فاتورة شراء', return: 'مرتجع بيع', supplier_return: 'مرتجع مورد' };
  const body = `
      <div class="grid">
        <div class="card"><strong>${typeMap[docType] || 'مستند'}</strong><div class="muted">رقم المستند: ${escapeHtml(header.docNo || '-')}</div></div>
        <div class="card"><strong>${escapeHtml(header.partyName || '-')}</strong><div class="muted">تاريخ الإنشاء: ${escapeHtml(formatDate(header.createdAt))}</div></div>
      </div>
      <table>
        <thead><tr><th>#</th><th>الصنف</th><th>SKU</th><th>الكمية</th><th>السعر/التكلفة</th><th>الخصم</th><th>الإجمالي</th></tr></thead>
        <tbody>
          ${lines.map((line: ArchiveDocumentLine, index: number) => `<tr><td>${index + 1}</td><td>${escapeHtml(line.name)}</td><td>${escapeHtml(line.sku)}</td><td>${escapeHtml(line.qty)}</td><td>${money(line.price ?? line.cost ?? 0)}</td><td>${money(line.discountTotal ?? 0)}</td><td>${money(line.lineTotal ?? 0)}</td></tr>`).join('') || '<tr><td colspan="7">لا توجد بنود</td></tr>'}
        </tbody>
      </table>
      ${payments.length ? `<table><thead><tr><th>طريقة الدفع</th><th>القيمة</th><th>مرجع</th></tr></thead><tbody>${payments.map((payment: ArchiveDocumentPayment) => `<tr><td>${escapeHtml(payment.method)}</td><td>${money(payment.amount)}</td><td>${escapeHtml(payment.referenceCode || payment.walletId || payment.terminalId || payment.cashboxId || '-')}</td></tr>`).join('')}</tbody></table>` : ''}
      <table class="totals"><tbody>
        <tr><td>الإجمالي</td><td>${money(header.total ?? 0)}</td></tr>
        <tr><td>الحالة</td><td>${escapeHtml(header.status || 'posted')}</td></tr>
      </tbody></table>
      <div class="footer"><span>المستند: ${escapeHtml(header.docNo || entityId)}</span><span>${escapeHtml(formatDate(header.createdAt))}</span></div>`;
  return { title: typeMap[docType] || 'مستند', fileName: `${docType}-${header.docNo || entityId}.pdf`, body };
}

export class DocumentService {
  private readonly permissionService = new PermissionService();

  constructor(private readonly queryService = new QueryService()) {}

  private recordOutput(input: { docType: string; entityId: string; outputKind: string; actorUserId?: string | null; fileName?: string; filePath?: string; metadata?: Record<string, unknown> }) {
    db.prepare(`
      INSERT INTO document_output_logs (id, doc_type, entity_id, output_kind, actor_user_id, file_name, file_path, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.docType,
      input.entityId,
      input.outputKind,
      input.actorUserId ?? null,
      input.fileName ?? null,
      input.filePath ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
      new Date().toISOString()
    );
  }

  async exportArchiveDocumentPdf(docType: string, entityId: string, actorUserId = 'system'): Promise<GeneratedPdf> {
    const payload = this.exportArchiveDocument(docType, entityId);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType, entityId, outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath });
    return pdf;
  }

  async exportArchiveBundlePdf(documents: Array<{ docType: string; entityId: string }>, actorUserId = 'system'): Promise<GeneratedPdf> {
    if (!documents.length) throw new Error('لا توجد مستندات محددة للتصدير');
    const sections = documents.map((doc) => {
      const details = this.queryService.getArchiveDocument(doc.docType, doc.entityId, { includeOutputLogs: false }) as ArchiveDocumentDetail;
      const payload = renderArchiveDocumentBody(doc.docType, doc.entityId, details);
      return sectionCard(payload.title, payload.body);
    }).join('');
    const html = baseLayout(`تجميع مستندات (${documents.length})`, `<div class="muted" style="margin-bottom:12px;">تم إنشاء هذا الملف من أرشيف المستندات داخل DAMAN POS.</div>${sections}`);
    const pdf = await renderPdf(html, 'تجميع مستندات', `archive-bundle-${new Date().toISOString().slice(0,10)}.pdf`);
    documents.forEach((doc) => this.recordOutput({ docType: doc.docType, entityId: doc.entityId, outputKind: 'bundle_pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { documents: documents.length } }));
    return pdf;
  }

  async exportCustomerStatementPdf(customerId: string, actorUserId = 'system'): Promise<GeneratedPdf> {
    const payload = this.exportCustomerStatement(customerId);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType: 'customer_statement', entityId: customerId, outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath });
    return pdf;
  }

  async exportSupplierStatementPdf(supplierId: string, actorUserId = 'system'): Promise<GeneratedPdf> {
    const payload = this.exportSupplierStatement(supplierId);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType: 'supplier_statement', entityId: supplierId, outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath });
    return pdf;
  }

  async exportStockCountSheetPdf(sessionId: string, actorUserId = 'system'): Promise<GeneratedPdf> {
    const payload = this.exportStockCountSheet(sessionId);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType: 'stock_count', entityId: sessionId, outputKind: 'sheet_pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath });
    return pdf;
  }

  async exportFinanceOverviewPdf(actorUserId = 'system', filters: unknown = {}): Promise<GeneratedPdf> {
    const payload = this.exportFinanceOverview(filters);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType: 'finance_overview', entityId: 'global', outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { filters } });
    return pdf;
  }

  async exportReportsOverviewCsv(actorUserId = 'system', filters: unknown = {}): Promise<GeneratedPdf> {
    const overview = this.queryService.getReportsOverview(filters) as ReportsOverview;
    const periodFilters = (filters ?? {}) as ReportPeriodFilters;
    const lines: string[] = [];
    lines.push(['item','value'].map(csvEscape).join(','));
    lines.push(['report_period', formatReportPeriodLabel(periodFilters)].map(csvEscape).join(','));
    lines.push(['from', periodFilters.from ?? ''].map(csvEscape).join(','));
    lines.push(['to', periodFilters.to ?? ''].map(csvEscape).join(','));
    lines.push(['salesCount', overview.salesCount].map(csvEscape).join(','));
    lines.push(['salesTotal', overview.salesTotal].map(csvEscape).join(','));
    lines.push(['returnsTotal', overview.returnsTotal].map(csvEscape).join(','));
    lines.push(['expensesTotal', overview.expensesTotal].map(csvEscape).join(','));
    lines.push(['commissionsTotal', overview.commissionsTotal].map(csvEscape).join(','));
    lines.push(['repairPaymentsTotal', overview.repairPaymentsTotal].map(csvEscape).join(','));
    lines.push(['netSales', overview.netSales].map(csvEscape).join(','));
    lines.push(['netOperational', overview.netOperational].map(csvEscape).join(','));
    for (const paymentMethod of overview.paymentMethods ?? []) {
      lines.push(['payment_method_' + paymentMethod.method, paymentMethod.total].map(csvEscape).join(','));
    }
    const file = await writeGeneratedFile(lines.join('\n'), 'تقارير عامة CSV', `reports-overview-${new Date().toISOString().slice(0,10)}.csv`);
    this.recordOutput({ docType: 'reports_overview', entityId: 'global', outputKind: 'csv', actorUserId, fileName: file.fileName, filePath: file.filePath, metadata: { rows: lines.length - 1, filters: periodFilters } });
    return file;
  }

  async exportReportsOverviewPdf(actorUserId = 'system', filters: unknown = {}): Promise<GeneratedPdf> {
    const payload = this.exportReportsOverview(filters);
    const pdf = await renderPdf(payload.html, payload.title, payload.fileName);
    this.recordOutput({ docType: 'reports_overview', entityId: 'global', outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { filters } });
    return pdf;
  }

  exportReportsOverview(filters: unknown = {}): DocumentPayload {
    const periodFilters = (filters ?? {}) as ReportPeriodFilters;
    const overview = this.queryService.getReportsOverview(filters) as ReportsOverview & { netSales: number; netOperational: number };
    const payments = (overview.paymentMethods ?? []).map((item) => `<div class="report-row"><strong>${escapeHtml(item.method)}</strong><span>${money(item.total ?? 0)}</span></div>`).join('') || '<div class="report-row">لا توجد طرق دفع</div>';
    const body = `
      <div class="grid">
        <div class="card"><strong>الفترة</strong><div class="muted">${formatReportPeriodLabel(periodFilters)}</div></div>
        <div class="card"><strong>عدد الفواتير</strong><div class="muted">${escapeHtml(String(overview.salesCount ?? 0))}</div></div>
        <div class="card"><strong>إجمالي المبيعات</strong><div class="muted">${money(overview.salesTotal ?? 0)}</div></div>
        <div class="card"><strong>المرتجعات</strong><div class="muted">${money(overview.returnsTotal ?? 0)}</div></div>
        <div class="card"><strong>المصروفات</strong><div class="muted">${money(overview.expensesTotal ?? 0)}</div></div>
        <div class="card"><strong>العمولات</strong><div class="muted">${money(overview.commissionsTotal ?? 0)}</div></div>
        <div class="card"><strong>صافي المبيعات</strong><div class="muted">${money(overview.netSales ?? 0)}</div></div>
        <div class="card"><strong>صافي التشغيل</strong><div class="muted">${money(overview.netOperational ?? 0)}</div></div>
      </div>
      <div class="pill">طرق الدفع</div>
      <div class="grid">${payments}</div>
      <div class="footer"><span>تم التوليد: ${escapeHtml(formatDate(new Date().toISOString()))}</span></div>
    `;
    return { title: 'ملخص التقارير', fileName: `reports-overview-${new Date().toISOString().slice(0,10)}.pdf`, html: baseLayout('ملخص التقارير', body) };
  }

  async exportFinancialConsistencyCsv(actorUserId = 'system', filters: unknown = {}): Promise<GeneratedPdf> {
    const review = this.queryService.getFinancialConsistencyReview(filters) as FinancialConsistencyReview;
    const lines: string[] = [];
    lines.push(['section','bucketKey','label','side','amount','status','difference','partyName','expected','actual','referenceType','referenceId','actionType','actionLabel','actionable','createdAt'].map(csvEscape).join(','));
    for (const bucket of review.buckets ?? []) {
      lines.push([
        'bucket',
        bucket.key ?? '',
        bucket.label ?? '',
        '',
        '',
        bucket.ok ? 'ok' : 'mismatch',
        bucket.difference ?? 0,
        '', '', '', '', '', '', '', '', ''
      ].map(csvEscape).join(','));
    }
    for (const detail of review.bucketDetails ?? []) {
      lines.push([
        'detail',
        detail.bucketKey ?? '',
        detail.label ?? '',
        detail.side ?? '',
        detail.amount ?? 0,
        '',
        '',
        '', '', '', '', '', '', '', '', ''
      ].map(csvEscape).join(','));
    }
    for (const issue of review.issues ?? []) {
      lines.push([
        'issue',
        issue.domain ?? '',
        issue.title ?? '',
        issue.severity ?? '',
        '',
        '',
        issue.difference ?? 0,
        issue.partyName ?? '',
        issue.expected ?? 0,
        issue.actual ?? 0,
        issue.referenceType ?? '',
        issue.referenceId ?? '',
        issue.actionType ?? '',
        issue.actionLabel ?? '',
        issue.actionable ? 'yes' : 'no',
        issue.createdAt ?? ''
      ].map(csvEscape).join(','));
    }
    const file = await writeGeneratedFile(lines.join('\n'), 'مراجعة الاتساق المالي CSV', `financial-consistency-${new Date().toISOString().slice(0,10)}.csv`);
    this.recordOutput({ docType: 'financial_consistency', entityId: 'global', outputKind: 'csv', actorUserId, fileName: file.fileName, filePath: file.filePath, metadata: { issues: review.issueCount ?? 0, mismatches: review.mismatchCount ?? 0 } });
    return file;
  }


  async exportWalletTransferSettlementCsv(filters: WalletTransferSettlementFilters = {}, actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'wallet_transfers', 'export', 'ليس لديك صلاحية تصدير تقارير المحافظ الإلكترونية');
    const settlement = this.queryService.getWalletTransferSettlement(filters, actorUserId) as unknown as WalletTransferSettlementPayload;
    const effectiveOperations = settlement.effectiveOperations ?? [];
    const buildBuckets = (dimension: 'wallet' | 'cashbox') => {
      const buckets = new Map<string, { name: string; operationCount: number; totalAmount: number; totalCommission: number; netIn: number; netOut: number }>();
      for (const row of effectiveOperations) {
        const name = dimension === 'wallet' ? String(row.walletName ?? 'غير معروف') : String(row.cashboxName ?? 'غير معروفة');
        const current = buckets.get(name) ?? { name, operationCount: 0, totalAmount: 0, totalCommission: 0, netIn: 0, netOut: 0 };
        current.operationCount += 1;
        current.totalAmount += Number(row.amount ?? 0);
        current.totalCommission += Number(row.commissionAmount ?? 0);
        if (dimension === 'wallet') {
          if (row.direction === 'cash_in') current.netIn += Number(row.netAmount ?? 0);
          else current.netOut += Number(row.netAmount ?? 0);
        } else {
          if (row.direction === 'cash_out') current.netIn += Number(row.amount ?? 0);
          else current.netOut += Number(row.amount ?? 0);
        }
        buckets.set(name, current);
      }
      return Array.from(buckets.values()).sort((a, b) => (b.totalAmount - a.totalAmount) || a.name.localeCompare(b.name, 'ar'));
    };
    const walletBuckets = buildBuckets('wallet');
    const cashboxBuckets = buildBuckets('cashbox');

    const lines: string[] = [];
    lines.push(['section','name','operationCount','totalAmount','totalCommission','netCashboxIn','netCashboxOut','netWalletIn','netWalletOut','direction','status','referenceCode','createdAt','cashboxName','walletName','note'].map(csvEscape).join(','));
    lines.push(['summary_all_activity','الفترة', settlement.summary.operationCount, settlement.summary.totalAmount, settlement.summary.totalCommission, settlement.summary.netCashboxIn, settlement.summary.netCashboxOut, settlement.summary.netWalletIn, settlement.summary.netWalletOut, '', '', '', '', '', '', ''].map(csvEscape).join(','));
    lines.push(['summary_effective_financial','الفترة', settlement.summary.effectiveOperationCount, settlement.summary.effectiveTotalAmount, settlement.summary.effectiveTotalCommission, settlement.summary.effectiveNetCashboxIn, settlement.summary.effectiveNetCashboxOut, settlement.summary.effectiveNetWalletIn, settlement.summary.effectiveNetWalletOut, '', '', '', '', '', '', ''].map(csvEscape).join(','));
    lines.push(['summary_reversals','الفترة', settlement.summary.reversalOperationCount, '', '', '', '', '', '', '', '', '', '', '', '', `reversed_source_count=${settlement.summary.reversedSourceCount}`].map(csvEscape).join(','));
    for (const bucket of walletBuckets) {
      lines.push(['wallet_bucket_effective', bucket.name, bucket.operationCount, bucket.totalAmount, bucket.totalCommission, '', '', bucket.netIn, bucket.netOut, '', '', '', '', '', bucket.name, ''].map(csvEscape).join(','));
    }
    for (const bucket of cashboxBuckets) {
      lines.push(['cashbox_bucket_effective', bucket.name, bucket.operationCount, bucket.totalAmount, bucket.totalCommission, bucket.netIn, bucket.netOut, '', '', '', '', '', '', bucket.name, '', ''].map(csvEscape).join(','));
    }
    for (const op of settlement.operations ?? []) {
      lines.push(['operation', '', '', op.amount ?? 0, op.commissionAmount ?? 0, '', '', '', '', op.direction ?? '', op.status ?? '', op.referenceCode ?? '', op.createdAt ?? '', op.cashboxName ?? '', op.walletName ?? '', op.note ?? ''].map(csvEscape).join(','));
    }
    const file = await writeGeneratedFile(lines.join('\n'), 'تسوية المحافظ CSV', `wallet-transfer-settlement-${new Date().toISOString().slice(0,10)}.csv`);
    this.recordOutput({ docType: 'wallet_transfer_settlement', entityId: 'global', outputKind: 'csv', actorUserId, fileName: file.fileName, filePath: file.filePath, metadata: { filters, operationCount: settlement.summary.operationCount ?? 0, effectiveOperationCount: settlement.summary.effectiveOperationCount ?? 0 } });
    return file;
  }

  async exportWalletTransferSettlementPdf(filters: WalletTransferSettlementFilters = {}, actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'wallet_transfers', 'export', 'ليس لديك صلاحية تصدير تقارير المحافظ الإلكترونية');
    const settlement = this.queryService.getWalletTransferSettlement(filters, actorUserId) as unknown as WalletTransferSettlementPayload;
    const summary = settlement.summary ?? { operationCount: 0, totalAmount: 0, totalCommission: 0, netCashboxIn: 0, netCashboxOut: 0, netWalletIn: 0, netWalletOut: 0, effectiveOperationCount: 0, reversedSourceCount: 0, reversalOperationCount: 0, effectiveTotalAmount: 0, effectiveTotalCommission: 0, effectiveNetCashboxIn: 0, effectiveNetCashboxOut: 0, effectiveNetWalletIn: 0, effectiveNetWalletOut: 0 };
    const filterLabel = [filters.from ? `من ${escapeHtml(filters.from)}` : null, filters.to ? `إلى ${escapeHtml(filters.to)}` : null, filters.status && filters.status !== 'all' ? `الحالة: ${escapeHtml(filters.status)}` : null].filter(Boolean).join(' • ') || 'كل العمليات';
    const effectiveOperations = settlement.effectiveOperations ?? [];
    const buildRows = (dimension: 'wallet' | 'cashbox') => {
      const buckets = new Map<string, { name: string; operationCount: number; totalAmount: number; totalCommission: number; netIn: number; netOut: number }>();
      for (const row of effectiveOperations) {
        const name = dimension === 'wallet' ? String(row.walletName ?? 'غير معروف') : String(row.cashboxName ?? 'غير معروفة');
        const current = buckets.get(name) ?? { name, operationCount: 0, totalAmount: 0, totalCommission: 0, netIn: 0, netOut: 0 };
        current.operationCount += 1;
        current.totalAmount += Number(row.amount ?? 0);
        current.totalCommission += Number(row.commissionAmount ?? 0);
        if (dimension === 'wallet') {
          if (row.direction === 'cash_in') current.netIn += Number(row.netAmount ?? 0);
          else current.netOut += Number(row.netAmount ?? 0);
        } else {
          if (row.direction === 'cash_out') current.netIn += Number(row.amount ?? 0);
          else current.netOut += Number(row.amount ?? 0);
        }
        buckets.set(name, current);
      }
      return Array.from(buckets.values()).sort((a, b) => (b.totalAmount - a.totalAmount) || a.name.localeCompare(b.name, 'ar'));
    };
    const walletRows = buildRows('wallet').map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.operationCount)}</td><td>${money(row.totalAmount)}</td><td>${money(row.totalCommission)}</td><td>${money(row.netIn)}</td><td>${money(row.netOut)}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد حركة مالية فعالة ضمن الفلاتر المحددة</td></tr>';
    const cashboxRows = buildRows('cashbox').map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.operationCount)}</td><td>${money(row.totalAmount)}</td><td>${money(row.totalCommission)}</td><td>${money(row.netIn)}</td><td>${money(row.netOut)}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد حركة خزن فعالة ضمن الفلاتر المحددة</td></tr>';
    const operationRows = (settlement.operations ?? []).slice(0, 200).map((row) => `<tr><td>${escapeHtml(formatDate(row.createdAt))}</td><td>${escapeHtml(row.walletName)}</td><td>${escapeHtml(row.cashboxName)}</td><td>${escapeHtml(row.direction === 'cash_in' ? 'إيداع للمحفظة' : 'سحب من المحفظة')}</td><td>${money(Number(row.amount ?? 0))}</td><td>${money(Number(row.commissionAmount ?? 0))}</td><td>${money(Number(row.netAmount ?? 0))}</td><td>${escapeHtml(row.referenceCode || '-')}</td><td>${escapeHtml(row.status || '-')}</td></tr>`).join('') || '<tr><td colspan="9">لا توجد عمليات ضمن الفلاتر المحددة</td></tr>';
    const body = `
      <div class="grid">
        <div class="card"><strong>تسوية المحافظ الإلكترونية</strong><div class="muted">${filterLabel}</div></div>
        <div class="card"><strong>عدد السجلات المطابقة</strong><div class="muted">${escapeHtml(summary.operationCount)}</div></div>
        <div class="card"><strong>الحركة المالية الفعلية</strong><div class="muted">${money(Number(summary.effectiveTotalAmount ?? 0))}</div></div>
        <div class="card"><strong>العمولات الفعلية</strong><div class="muted">${money(Number(summary.effectiveTotalCommission ?? 0))}</div></div>
        <div class="card"><strong>صافي دخول الخزنة</strong><div class="muted">${money(Number(summary.effectiveNetCashboxIn ?? 0) - Number(summary.effectiveNetCashboxOut ?? 0))}</div></div>
        <div class="card"><strong>صافي حركة المحافظ</strong><div class="muted">${money(Number(summary.effectiveNetWalletIn ?? 0) - Number(summary.effectiveNetWalletOut ?? 0))}</div></div>
      </div>
      <div class="grid">
        <div class="card"><strong>العمليات الفعالة</strong><div class="muted">${escapeHtml(summary.effectiveOperationCount)}</div></div>
        <div class="card"><strong>الأصول المعكوسة</strong><div class="muted">${escapeHtml(summary.reversedSourceCount)}</div></div>
        <div class="card"><strong>قيود العكس</strong><div class="muted">${escapeHtml(summary.reversalOperationCount)}</div></div>
      </div>
      <div class="pill">تسوية المحافظ الفعلية</div>
      <table><thead><tr><th>المحفظة</th><th>عدد العمليات</th><th>إجمالي الحركة</th><th>العمولات</th><th>داخل المحفظة</th><th>خارج المحفظة</th></tr></thead><tbody>${walletRows}</tbody></table>
      <div class="pill">تسوية الخزن المرتبطة الفعلية</div>
      <table><thead><tr><th>الخزنة</th><th>عدد العمليات</th><th>إجمالي الحركة</th><th>العمولات</th><th>داخل الخزنة</th><th>خارج الخزنة</th></tr></thead><tbody>${cashboxRows}</tbody></table>
      <div class="pill">سجل الفترة (أحدث 200 سجل مطابق)</div>
      <table><thead><tr><th>الوقت</th><th>المحفظة</th><th>الخزنة</th><th>الاتجاه</th><th>المبلغ</th><th>العمولة</th><th>الصافي</th><th>المرجع</th><th>الحالة</th></tr></thead><tbody>${operationRows}</tbody></table>
      <div class="footer"><span>عدد السجلات في التقرير: ${escapeHtml(String(settlement.operations?.length ?? 0))}</span><span>${escapeHtml(formatDate(new Date().toISOString()))}</span></div>`;
    const pdf = await renderPdf(baseLayout('تسوية المحافظ الإلكترونية', body), 'تسوية المحافظ الإلكترونية', `wallet-transfer-settlement-${new Date().toISOString().slice(0,10)}.pdf`);
    this.recordOutput({ docType: 'wallet_transfer_settlement', entityId: 'global', outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { filters, operationCount: settlement.summary.operationCount ?? 0, effectiveOperationCount: settlement.summary.effectiveOperationCount ?? 0 } });
    return pdf;
  }


  async exportServiceMachinesReportCsv(filters: ServiceMachinesReportFilters = {}, actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'service_machines', 'export', 'ليس لديك صلاحية تصدير تقارير ماكينات الخدمات');
    const report = this.queryService.getServiceMachinesReport(filters, actorUserId) as unknown as ServiceMachinesReportPayload;
    const lines: string[] = [];
    lines.push(['section','name','operationCount','amount','cashCollected','commissionAmount','cashboxIn','cashboxOut','netCashImpact','machineDelta','outstandingDelta','status','referenceCode','createdAt','machineName','cashboxName','serviceName','paymentMethod','note'].map(csvEscape).join(','));
    lines.push(['summary_effective','الفترة', report.summary.effectiveOperationCount, report.summary.totalRechargeAmount + report.summary.totalSaleAmount + report.summary.totalSettlementAmount, report.summary.totalCashCollected, report.summary.totalCommission, '', '', report.summary.netCashImpact, report.summary.netMachineImpact, report.summary.outstandingPayable, '', '', '', '', '', '', '', ''].map(csvEscape).join(','));
    lines.push(['summary_reversals','الفترة', report.summary.reversalEntryCount, '', '', '', '', '', '', '', '', `reversed_source_count=${report.summary.reversedSourceCount}`, '', '', '', '', '', '', ''].map(csvEscape).join(','));
    for (const row of Object.values(report.breakdown ?? {})) {
      lines.push(['breakdown', row.label, row.operationCount, row.amount, row.cashCollected, row.commissionAmount, row.cashboxIn, row.cashboxOut, row.netCashImpact, row.machineDelta, row.outstandingDelta, `reversal_entries=${row.reversalEntryCount}`, '', '', '', '', '', '', ''].map(csvEscape).join(','));
    }
    for (const bucket of report.machineBuckets ?? []) {
      lines.push(['machine_bucket', bucket.machineName, bucket.operationCount, bucket.rechargeAmount + bucket.saleAmount + bucket.settlementAmount, bucket.cashCollected, bucket.commissionAmount, '', '', '', bucket.machineDelta, bucket.outstandingDelta, '', '', '', bucket.machineName, '', '', '', `current_balance=${bucket.currentBalance} | current_outstanding=${bucket.currentOutstandingPayable}`].map(csvEscape).join(','));
    }
    for (const bucket of report.cashboxBuckets ?? []) {
      lines.push(['cashbox_bucket', bucket.cashboxName, bucket.operationCount, '', '', '', bucket.cashboxIn, bucket.cashboxOut, bucket.netCashImpact, '', '', '', '', '', '', bucket.cashboxName, '', '', ''].map(csvEscape).join(','));
    }
    for (const op of report.operations ?? []) {
      lines.push(['operation', op.sourceType, '', op.amount, op.cashCollected, op.commissionAmount, op.cashboxIn, op.cashboxOut, op.netCashImpact, op.machineDelta, op.outstandingDelta, `${op.status}${op.isReversalEntry ? ' / reversal' : ''}`, op.referenceCode ?? '', op.createdAt ?? '', op.machineName ?? '', op.cashboxName ?? '', op.serviceName ?? '', op.paymentMethod ?? '', op.note ?? ''].map(csvEscape).join(','));
    }
    const file = await writeGeneratedFile(lines.join('\n'), 'تقرير ماكينات الخدمات CSV', `service-machines-report-${new Date().toISOString().slice(0,10)}.csv`);
    this.recordOutput({ docType: 'service_machines_report', entityId: 'global', outputKind: 'csv', actorUserId, fileName: file.fileName, filePath: file.filePath, metadata: { filters, operationCount: report.summary.operationCount ?? 0, effectiveOperationCount: report.summary.effectiveOperationCount ?? 0 } });
    return file;
  }

  async exportServiceMachinesReportPdf(filters: ServiceMachinesReportFilters = {}, actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'service_machines', 'export', 'ليس لديك صلاحية تصدير تقارير ماكينات الخدمات');
    const report = this.queryService.getServiceMachinesReport(filters, actorUserId) as unknown as ServiceMachinesReportPayload;
    const summary = report.summary ?? { operationCount: 0, effectiveOperationCount: 0, reversedSourceCount: 0, reversalEntryCount: 0, totalCommission: 0, totalCashCollected: 0, totalRechargeAmount: 0, totalSaleAmount: 0, totalSettlementAmount: 0, netCashImpact: 0, netMachineImpact: 0, outstandingPayable: 0 };
    const filterLabel = [filters.from ? `من ${escapeHtml(filters.from)}` : null, filters.to ? `إلى ${escapeHtml(filters.to)}` : null, filters.status && filters.status !== 'all' ? `الحالة: ${escapeHtml(filters.status)}` : null].filter(Boolean).join(' • ') || 'كل الحركات';
    const breakdownRows = Object.values(report.breakdown ?? {}).map((row) => `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.operationCount)}</td><td>${money(Number(row.amount ?? 0))}</td><td>${money(Number(row.cashCollected ?? 0))}</td><td>${money(Number(row.commissionAmount ?? 0))}</td><td>${money(Number(row.netCashImpact ?? 0))}</td><td>${money(Number(row.outstandingDelta ?? 0))}</td><td>${escapeHtml(row.reversalEntryCount)}</td></tr>`).join('') || '<tr><td colspan="8">لا توجد بيانات فعالة ضمن الفلاتر المحددة</td></tr>';
    const machineRows = (report.machineBuckets ?? []).map((row) => `<tr><td>${escapeHtml(row.machineName)}</td><td>${escapeHtml(row.provider || '-')}</td><td>${escapeHtml(row.agentName || '-')}</td><td>${escapeHtml(row.operationCount)}</td><td>${money(Number(row.rechargeAmount ?? 0))}</td><td>${money(Number(row.saleAmount ?? 0))}</td><td>${money(Number(row.settlementAmount ?? 0))}</td><td>${money(Number(row.cashCollected ?? 0))}</td><td>${money(Number(row.commissionAmount ?? 0))}</td><td>${money(Number(row.currentBalance ?? 0))}</td><td>${money(Number(row.currentOutstandingPayable ?? 0))}</td></tr>`).join('') || '<tr><td colspan="11">لا توجد ماكينات مطابقة للفلاتر المحددة</td></tr>';
    const cashboxRows = (report.cashboxBuckets ?? []).map((row) => `<tr><td>${escapeHtml(row.cashboxName)}</td><td>${escapeHtml(row.operationCount)}</td><td>${money(Number(row.cashboxIn ?? 0))}</td><td>${money(Number(row.cashboxOut ?? 0))}</td><td>${money(Number(row.netCashImpact ?? 0))}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد خزائن مرتبطة بالحركات المحددة</td></tr>';
    const operationRows = (report.operations ?? []).slice(0, 250).map((row) => `<tr><td>${escapeHtml(formatDate(row.createdAt))}</td><td>${escapeHtml(row.machineName)}</td><td>${escapeHtml(row.sourceType === 'recharge' ? 'شحن' : row.sourceType === 'sale' ? 'بيع خدمة' : 'سداد')}</td><td>${escapeHtml(row.serviceName || row.paymentMethod || '-')}</td><td>${escapeHtml(row.cashboxName || '-')}</td><td>${money(Number(row.amount ?? 0))}</td><td>${money(Number(row.cashCollected ?? 0))}</td><td>${money(Number(row.commissionAmount ?? 0))}</td><td>${money(Number(row.netCashImpact ?? 0))}</td><td>${escapeHtml(`${row.status}${row.isReversalEntry ? ' / reversal' : ''}`)}</td></tr>`).join('') || '<tr><td colspan="10">لا توجد سجلات ضمن الفلاتر المحددة</td></tr>';
    const body = `
      <div class="grid">
        <div class="card"><strong>تقرير ماكينات الخدمات</strong><div class="muted">${filterLabel}</div></div>
        <div class="card"><strong>العمليات الفعالة</strong><div class="muted">${escapeHtml(summary.effectiveOperationCount)}</div></div>
        <div class="card"><strong>قيود العكس</strong><div class="muted">${escapeHtml(summary.reversalEntryCount)}</div></div>
        <div class="card"><strong>الأصول المعكوسة</strong><div class="muted">${escapeHtml(summary.reversedSourceCount)}</div></div>
        <div class="card"><strong>صافي أثر الخزنة</strong><div class="muted">${money(Number(summary.netCashImpact ?? 0))}</div></div>
        <div class="card"><strong>صافي المتبقي المستحق</strong><div class="muted">${money(Number(summary.outstandingPayable ?? 0))}</div></div>
        <div class="card"><strong>صافي الكاش المحصل</strong><div class="muted">${money(Number(summary.totalCashCollected ?? 0))}</div></div>
        <div class="card"><strong>صافي العمولة</strong><div class="muted">${money(Number(summary.totalCommission ?? 0))}</div></div>
      </div>
      <div class="pill">تفصيل الحركة الفعالة حسب النوع</div>
      <table><thead><tr><th>النوع</th><th>عدد العمليات</th><th>الصافي</th><th>الكاش المحصل</th><th>العمولة</th><th>أثر الخزنة</th><th>أثر المتبقي</th><th>قيود العكس</th></tr></thead><tbody>${breakdownRows}</tbody></table>
      <div class="pill">تفصيل الماكينات</div>
      <table><thead><tr><th>الماكينة</th><th>المزود</th><th>المندوب</th><th>عدد العمليات</th><th>صافي الشحن</th><th>صافي البيع</th><th>صافي السداد</th><th>الكاش المحصل</th><th>العمولة</th><th>الرصيد الحالي</th><th>المتبقي الحالي</th></tr></thead><tbody>${machineRows}</tbody></table>
      <div class="pill">أثر الخزن</div>
      <table><thead><tr><th>الخزنة</th><th>عدد العمليات</th><th>داخل</th><th>خارج</th><th>الصافي</th></tr></thead><tbody>${cashboxRows}</tbody></table>
      <div class="pill">سجل الفترة (أحدث 250 سجل مطابق)</div>
      <table><thead><tr><th>الوقت</th><th>الماكينة</th><th>النوع</th><th>التفصيل</th><th>الخزنة</th><th>القيمة</th><th>الكاش</th><th>العمولة</th><th>أثر الخزنة</th><th>الحالة</th></tr></thead><tbody>${operationRows}</tbody></table>
      <div class="footer"><span>إجمالي السجلات المطابقة: ${escapeHtml(String(report.operations?.length ?? 0))}</span><span>${escapeHtml(formatDate(new Date().toISOString()))}</span></div>`;
    const pdf = await renderPdf(baseLayout('تقرير ماكينات الخدمات', body), 'تقرير ماكينات الخدمات', `service-machines-report-${new Date().toISOString().slice(0,10)}.pdf`);
    this.recordOutput({ docType: 'service_machines_report', entityId: 'global', outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { filters, operationCount: report.summary.operationCount ?? 0, effectiveOperationCount: report.summary.effectiveOperationCount ?? 0 } });
    return pdf;
  }

  async exportPerfumeReportsCsv(actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'Perfumes', 'export_reports', 'ليس لديك صلاحية تصدير تقارير العطور');
    this.permissionService.ensure(actorUserId, 'Perfumes', 'view_reports', 'ليس لديك صلاحية الاطلاع على تقارير العطور');
    const overview = this.queryService.getPerfumeOverview(actorUserId) as unknown as PerfumeOverview;
    const reports = overview.reports;
    const lines: string[] = [];
    lines.push(['section','name','sizeMl','qtySold','revenue','estimatedCost','profit','productionCost','producedBottles','batches','rawStockAlerts','totalProfit','totalLossMl','totalLossCost'].map(csvEscape).join(','));
    lines.push(['summary','العطور','','','','','',reports.productionCost,reports.producedBottles,reports.batches,reports.rawStockAlerts,reports.totalProfit,reports.totalLossMl ?? 0,reports.totalLossCost ?? 0].map(csvEscape).join(','));
    for (const row of reports.topSelling ?? []) {
      lines.push(['top_selling', row.perfumeName, row.sizeMl, row.qtySold, row.revenue, row.estimatedCost, row.profit, '', '', '', '', '', '', ''].map(csvEscape).join(','));
    }
    const file = await writeGeneratedFile(lines.join('\n'), 'تقارير العطور CSV', `perfume-reports-${new Date().toISOString().slice(0,10)}.csv`);
    this.recordOutput({ docType: 'perfume_reports', entityId: 'global', outputKind: 'csv', actorUserId, fileName: file.fileName, filePath: file.filePath, metadata: { topSellingCount: reports.topSelling?.length ?? 0 } });
    return file;
  }

  async exportPerfumeReportsPdf(actorUserId = 'system'): Promise<GeneratedPdf> {
    this.permissionService.ensure(actorUserId, 'Perfumes', 'export_reports', 'ليس لديك صلاحية تصدير تقارير العطور');
    this.permissionService.ensure(actorUserId, 'Perfumes', 'view_reports', 'ليس لديك صلاحية الاطلاع على تقارير العطور');
    const overview = this.queryService.getPerfumeOverview(actorUserId) as unknown as PerfumeOverview;
    const reports = overview.reports;
    const rows = (reports.topSelling ?? []).map((row: PerfumeOverview['reports']['topSelling'][number]) => `<tr><td>${escapeHtml(row.perfumeName)}</td><td>${escapeHtml(String(row.sizeMl))}ml</td><td>${escapeHtml(String(row.qtySold))}</td><td>${money(Number(row.revenue ?? 0))}</td><td>${money(Number(row.estimatedCost ?? 0))}</td><td>${money(Number(row.profit ?? 0))}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد مبيعات عطور بعد</td></tr>';
    const body = `
      <div class="grid">
        <div class="card"><strong>تقارير العطور</strong><div class="muted">ملخص تشغيل القسم</div></div>
        <div class="card"><strong>تكلفة الإنتاج</strong><div class="muted">${money(Number(reports.productionCost ?? 0))}</div></div>
        <div class="card"><strong>إجمالي الربح التقديري</strong><div class="muted">${money(Number(reports.totalProfit ?? 0))}</div></div>
        <div class="card"><strong>تنبيهات الخام</strong><div class="muted">${escapeHtml(String(reports.rawStockAlerts ?? 0))}</div></div>
        <div class="card"><strong>الزجاجات المنتجة</strong><div class="muted">${escapeHtml(String(reports.producedBottles ?? 0))}</div></div>
        <div class="card"><strong>دفعات الإنتاج</strong><div class="muted">${escapeHtml(String(reports.batches ?? 0))}</div></div>
        <div class="card"><strong>إجمالي الفاقد</strong><div class="muted">${money(Number(reports.totalLossMl ?? 0))} ml</div></div>
        <div class="card"><strong>تكلفة الفاقد</strong><div class="muted">${money(Number(reports.totalLossCost ?? 0))}</div></div>
      </div>
      <div class="pill">أفضل العطور مبيعًا</div>
      <table><thead><tr><th>العطر</th><th>الحجم</th><th>المباع</th><th>الإيراد</th><th>التكلفة</th><th>الربح</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="footer"><span>تم التوليد: ${escapeHtml(formatDate(new Date().toISOString()))}</span><span>عدد السجلات: ${escapeHtml(String(reports.topSelling?.length ?? 0))}</span></div>`;
    const pdf = await renderPdf(baseLayout('تقارير العطور', body), 'تقارير العطور', `perfume-reports-${new Date().toISOString().slice(0,10)}.pdf`);
    this.recordOutput({ docType: 'perfume_reports', entityId: 'global', outputKind: 'pdf', actorUserId, fileName: pdf.fileName, filePath: pdf.filePath, metadata: { topSellingCount: reports.topSelling?.length ?? 0 } });
    return pdf;
  }


  exportFinanceOverview(filters: unknown = {}): DocumentPayload {
    const periodFilters = (filters ?? {}) as ReportPeriodFilters;
    const finance = this.queryService.getFinanceOverview(filters) as unknown as FinanceOverview & { salesTotal: number; grossSales: number; expensesTotal: number; commissionsTotal: number };
    const monthlyRows = (finance.monthlyPnl ?? []).map((row) => `
      <tr>
        <td>${escapeHtml(row.period)}</td>
        <td>${money(row.sales ?? 0)}</td>
        <td>${money(row.returns ?? 0)}</td>
        <td>${money(row.netSales ?? 0)}</td>
        <td>${money(row.cost ?? 0)}</td>
        <td>${money(row.expenses ?? 0)}</td>
        <td>${money(row.net ?? 0)}</td>
      </tr>`).join('') || '<tr><td colspan="7">لا توجد بيانات فترات بعد</td></tr>';

    const body = `
      <div class="grid">
        <div class="card"><strong>الفترة</strong><div class="muted">${formatReportPeriodLabel(periodFilters)}</div></div>
        <div class="card"><strong>إجمالي المبيعات</strong><div class="muted">${money(finance.salesTotal ?? 0)}</div></div>
        <div class="card"><strong>صافي المبيعات</strong><div class="muted">${money(finance.grossSales ?? 0)}</div></div>
        <div class="card"><strong>إجمالي الربح</strong><div class="muted">${money(finance.grossProfit ?? 0)} • هامش ${escapeHtml(finance.grossMarginPct ?? 0)}%</div></div>
        <div class="card"><strong>صافي الربح</strong><div class="muted">${money(finance.netProfit ?? 0)} • هامش ${escapeHtml(finance.netMarginPct ?? 0)}%</div></div>
        <div class="card"><strong>المصروفات</strong><div class="muted">${money(finance.expensesTotal ?? 0)} • نسبة ${escapeHtml(finance.expenseRatioPct ?? 0)}%</div></div>
        <div class="card"><strong>العمولات</strong><div class="muted">${money(finance.commissionsTotal ?? 0)} • نسبة ${escapeHtml(finance.commissionRatioPct ?? 0)}%</div></div>
        <div class="card"><strong>المقبوضات النقدية</strong><div class="muted">${money(finance.cashInflows ?? 0)}</div></div>
        <div class="card"><strong>المدفوعات النقدية</strong><div class="muted">${money(finance.cashOutflows ?? 0)} • صافي ${money(finance.netCashFlow ?? 0)}</div></div>
      </div>

      <table>
        <thead><tr><th>الفترة</th><th>المبيعات</th><th>المرتجعات</th><th>صافي المبيعات</th><th>التكلفة</th><th>المصروفات</th><th>صافي الربح</th></tr></thead>
        <tbody>${monthlyRows}</tbody>
      </table>

      <table class="totals"><tbody>
        <tr><td>متوسط الفاتورة</td><td>${money(finance.averageInvoice ?? 0)}</td></tr>
        <tr><td>الحد التشغيلي التقريبي</td><td>${money(finance.operatingBreakevenSales ?? 0)}</td></tr>
        <tr><td>أرصدة العملاء</td><td>${money(finance.customerReceivables ?? 0)}</td></tr>
        <tr><td>أرصدة الموردين</td><td>${money(finance.supplierPayables ?? 0)}</td></tr>
      </tbody></table>
    `;
    return { title: 'الملخص المالي والجدوى التشغيلية', fileName: `finance-overview-${new Date().toISOString().slice(0,10)}.pdf`, html: baseLayout('الملخص المالي والجدوى التشغيلية', body) };
  }

  exportStockCountSheet(sessionId: string): DocumentPayload {
    const details = this.queryService.getStockCountSessionDetails(sessionId, { includeOutputLogs: false }) as unknown as StockCountSessionDetail;
    const session = details.session ?? {};
    const lines = details.lines ?? [];
    const body = `
      <div class="grid">
        <div class="card"><strong>ورقة جرد مخزن</strong><div class="muted">الجلسة: ${escapeHtml(session.sessionNo || sessionId)}</div></div>
        <div class="card"><strong>الحالة</strong><div class="muted">${escapeHtml(session.status || '-')} • ${escapeHtml(formatDate(session.createdAt))}</div></div>
      </div>
      <table>
        <thead><tr><th>#</th><th>SKU</th><th>الصنف</th><th>الكمية المتوقعة</th><th>الكمية المعدودة</th><th>الفرق</th></tr></thead>
        <tbody>
          ${lines.map((line, index: number) => `<tr><td>${index + 1}</td><td>${escapeHtml(line.sku)}</td><td>${escapeHtml(line.name)}</td><td>${escapeHtml(line.expectedQty)}</td><td>${escapeHtml(line.countedQty)}</td><td>${escapeHtml(line.varianceQty)}</td></tr>`).join('') || '<tr><td colspan="6">لا توجد سطور</td></tr>'}
        </tbody>
      </table>
      <div class="footer"><span>ملاحظات الجلسة: ${escapeHtml(session.note || '-')}</span><span>عدد السطور: ${lines.length}</span></div>`;
    return { title: 'ورقة جرد', fileName: `stock-count-${session.sessionNo || sessionId}.pdf`, html: baseLayout('ورقة جرد', body) };
  }

  exportArchiveDocument(docType: string, entityId: string): DocumentPayload {
    const details = this.queryService.getArchiveDocument(docType, entityId, { includeOutputLogs: false }) as ArchiveDocumentDetail;
    const payload = renderArchiveDocumentBody(docType, entityId, details);
    return { title: payload.title, fileName: payload.fileName, html: baseLayout(payload.title, payload.body) };
  }

  exportCustomerStatement(customerId: string): DocumentPayload {
    const details = this.queryService.getCustomerDetails(customerId) as CustomerStatementPayload;
    const customer = details.customer ?? {};
    const ledger = details.ledger ?? [];
    const sales = details.sales ?? [];
    const stats = details.stats ?? {};
    const reminder = `<div class="card"><strong>${escapeHtml(getCustomerBalanceHeadline(customer.balance ?? 0))}</strong><div class="muted">${escapeHtml(getCustomerBalanceDescription(customer.balance ?? 0))}</div></div>`;
    const body = `
      <div class="grid">
        <div class="card"><strong>كشف حساب عميل</strong><div class="muted">${escapeHtml(customer.name || '-')} • ${escapeHtml(customer.code || '-')}</div></div>
        <div class="card"><strong>الرصيد الحالي</strong><div class="muted">${money(customer.balance ?? 0)}</div></div>
        <div class="card"><strong>نقاط الولاء</strong><div class="muted">${escapeHtml(customer.loyaltyPoints ?? 0)} نقطة</div></div>
        ${reminder}
      </div>
      <table>
        <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الرصيد بعد القيد</th><th>المرجع</th></tr></thead>
        <tbody>
          ${ledger.map((row: StatementLedgerRow) => `<tr><td>${escapeHtml(formatDate(row.createdAt))}</td><td>${escapeHtml(getCustomerLedgerDisplayTitle(row.entryType, row.refType))}</td><td>${money(row.amount)}</td><td>${money(row.balanceAfter)}</td><td>${escapeHtml(getCustomerLedgerReferenceDescription(row.entryType, row.refType))}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد قيود</td></tr>'}
        </tbody>
      </table>
      <table>
        <thead><tr><th colspan="3">ملف مشتريات العميل الأخيرة</th></tr><tr><th>الفاتورة</th><th>القيمة</th><th>التاريخ</th></tr></thead>
        <tbody>
          ${sales.map((row) => `<tr><td>${escapeHtml(row.invoiceNo || '-')}</td><td>${money(row.total || 0)}</td><td>${escapeHtml(formatDate(row.createdAt))}</td></tr>`).join('') || '<tr><td colspan="3">لا توجد فواتير بيع مرتبطة بعد</td></tr>'}
        </tbody>
      </table>
      <div class="footer"><span>عدد الفواتير: ${escapeHtml(stats.salesCount ?? 0)}</span><span>إجمالي المشتريات: ${money(stats.salesTotal ?? 0)}</span></div>`;
    return { title: 'كشف حساب عميل', fileName: `customer-statement-${customer.code || customerId}.pdf`, html: baseLayout('كشف حساب عميل', body) };
  }

  exportSupplierStatement(supplierId: string): DocumentPayload {
    const details = this.queryService.getSupplierStatement(supplierId) as SupplierStatementPayload;
    const supplier = details.supplier ?? {};
    const ledger = details.ledger ?? [];
    const reminder = `<div class="card"><strong>${escapeHtml(getSupplierBalanceHeadline(supplier.balance ?? 0))}</strong><div class="muted">${escapeHtml(getSupplierBalanceDescription(supplier.balance ?? 0))}</div></div>`;
    const body = `
      <div class="grid">
        <div class="card"><strong>كشف حساب مورد</strong><div class="muted">${escapeHtml(supplier.name || '-')} • ${escapeHtml(supplier.code || '-')}</div></div>
        <div class="card"><strong>الرصيد الحالي</strong><div class="muted">${money(supplier.balance ?? 0)}</div></div>
        ${reminder}
      </div>
      <table>
        <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الرصيد بعد القيد</th><th>المرجع</th></tr></thead>
        <tbody>
          ${ledger.map((row: StatementLedgerRow) => `<tr><td>${escapeHtml(formatDate(row.createdAt))}</td><td>${escapeHtml(getSupplierLedgerDisplayTitle(row.refType))}</td><td>${money(row.amount)}</td><td>${money(row.balanceAfter)}</td><td>${escapeHtml(getSupplierLedgerReferenceDescription(row.refType))}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد قيود</td></tr>'}
        </tbody>
      </table>`;
    return { title: 'كشف حساب مورد', fileName: `supplier-statement-${supplier.code || supplierId}.pdf`, html: baseLayout('كشف حساب مورد', body) };
  }
}
