import * as QRCode from 'qrcode';
import { isValidTrackingCode } from '../../../shared/tracking/tracking-code.js';
import type {
  ArchiveDocumentDetail,
  ArchiveDocumentLine,
  ArchiveDocumentPayment,
  BarcodeSheetPrintPayload,
  DrawerSettlementPrintPayload,
  InvoiceArchiveDocumentRow,
  PerfumeLabelPrintPayload,
  PrintableSaleLine,
  PrintableSalePayment,
  PurchaseDetailsPayload,
  RepairOrderPrintPayload,
  SaleReceiptPayload,
  SupplierLedgerEntry,
  SupplierStatementPayload,
  WalletTransferPrintPayload
} from '../../../shared/types/ipc.js';
import {
  a4Shell,
  barcodeRuntime,
  companyProfile,
  documentTypeLabel,
  escapeHtml,
  fileDataUrl,
  formatDate,
  money,
  paymentLabel,
  renderA4Table,
  renderThermalTable,
  thermalShell,
  transferDirectionLabel
} from './shared.js';

function repairStatusLabel(status: string): string {
  switch (String(status || '').trim().toLowerCase()) {
    case 'received':
      return 'قيد الاستلام';
    case 'diagnosing':
      return 'قيد الفحص';
    case 'repairing':
    case 'in_progress':
      return 'قيد الصيانة';
    case 'ready':
      return 'جاهز للتسليم';
    case 'delivered':
      return 'تم التسليم';
    default:
      return status || '—';
  }
}

export function normalizeSalePayload(payload: SaleReceiptPayload): SaleReceiptPayload {
  const profile = companyProfile();
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  const payments = Array.isArray(payload.payments) ? payload.payments : [];
  if (!lines.length) throw new Error('لا يمكن بناء مستند بيع بدون أصناف');
  if (!payments.length) throw new Error('لا يمكن بناء مستند بيع بدون وسائل دفع');

  const normalizedLines: PrintableSaleLine[] = lines.map((line) => ({
    sku: line.sku || '-',
    name: line.name || '-',
    qty: Number(line.qty || 0),
    price: Number(line.price || 0),
    discountTotal: Number(line.discountTotal || 0),
    lineTotal: Number(line.lineTotal || 0)
  }));

  const normalizedPayments: PrintableSalePayment[] = payments.map((payment) => ({
    method: payment.method || 'cash',
    amount: Number(payment.amount || 0),
    reference: payment.reference || null,
    terminalId: payment.terminalId || null,
    walletId: payment.walletId || null
  }));

  return {
    ...payload,
    storeName: payload.storeName || profile.companyName,
    storeAddress: payload.storeAddress || [profile.branchName, profile.address].filter(Boolean).join(' • '),
    storePhone: payload.storePhone || profile.phone,
    createdAt: payload.createdAt,
    status: payload.status || 'posted',
    customerName: payload.customerName || 'بيع سريع',
    customerPhone: payload.customerPhone || '',
    cashierName: payload.cashierName || '-',
    notes: payload.notes || '',
    subtotal: Number(payload.subtotal || 0),
    discountTotal: Number(payload.discountTotal || 0),
    taxTotal: Number(payload.taxTotal || 0),
    total: Number(payload.total || 0),
    lines: normalizedLines,
    payments: normalizedPayments
  };
}

// Phase 97: additive invoice tracking QR. Renders ONLY when a VALID public_tracking_code is present in
// the payload (read-only — no DB access, no ensureTrackingCode, no mutation). The QR encodes the tracking
// code STRING only — no PII, no internal id, no customer phone, no totals/ledger.
async function buildTrackingQrBlock(code: string | undefined): Promise<string> {
  if (!code || !isValidTrackingCode(code)) return '';
  const dataUrl = await QRCode.toDataURL(code, { margin: 0, width: 164, color: { dark: '#000000', light: '#ffffff' } });
  return `<div class="tracking-qr" style="text-align:center;margin-top:1.6mm">
    <img alt="tracking" src="${dataUrl}" style="width:18mm;height:18mm;display:block;margin:0 auto" />
    <div style="font-size:9px;margin-top:.6mm">امسح الكود لمتابعة حالة الفاتورة</div>
    <div style="font-size:9px;direction:ltr;margin-top:.3mm">كود التتبّع: ${escapeHtml(code)}</div>
  </div>`;
}

export async function buildSaleA4(payload: SaleReceiptPayload) {
  const trackingQrHtml = await buildTrackingQrBlock(payload.publicTrackingCode);
  const items = renderA4Table(
    ['الصنف', 'SKU', 'الكمية', 'السعر', 'الخصم', 'الإجمالي'],
    payload.lines.map((line) => [
      escapeHtml(line.name),
      escapeHtml(line.sku || '-'),
      escapeHtml(line.qty),
      escapeHtml(money(line.price)),
      escapeHtml(money(line.discountTotal || 0)),
      escapeHtml(money(line.lineTotal))
    ]),
    [2, 3, 4, 5]
  );
  const payments = renderA4Table(
    ['الطريقة', 'القيمة', 'المرجع'],
    payload.payments.map((payment) => [
      escapeHtml(paymentLabel(payment.method)),
      escapeHtml(money(payment.amount)),
      escapeHtml(payment.reference || payment.terminalId || payment.walletId || '—')
    ]),
    [1]
  );
  return a4Shell('فاتورة بيع', {
    badge: 'بيع',
    meta: [`رقم الفاتورة: ${payload.invoiceNo}`, `التاريخ: ${formatDate(payload.createdAt)}`, `الحالة: ${payload.status || 'posted'}`],
    summaryCards: [
      { title: 'العميل', value: payload.customerName || 'بيع سريع', note: payload.customerPhone || '—' },
      { title: 'الكاشير', value: payload.cashierName || '-', note: payload.storeName || companyProfile().companyName }
    ],
    bodyHtml: `
      <div class="section"><h2 class="section-title">الأصناف</h2>${items}</div>
      <div class="section"><h2 class="section-title">وسائل الدفع</h2>${payments}</div>
      <div class="totals-box">
        <div class="row"><span>الإجمالي قبل الخصم</span><span>${escapeHtml(money(payload.subtotal))}</span></div>
        <div class="row"><span>الخصم</span><span>${escapeHtml(money(payload.discountTotal))}</span></div>
        <div class="row"><span>الضريبة</span><span>${escapeHtml(money(payload.taxTotal))}</span></div>
        <div class="row grand"><span>الإجمالي النهائي</span><span>${escapeHtml(money(payload.total))}</span></div>
      </div>
      ${payload.notes ? `<div class="note-box"><strong>ملاحظات:</strong><br />${escapeHtml(payload.notes)}</div>` : ''}
      ${trackingQrHtml}
    `
  });
}

export async function buildSaleThermal(payload: SaleReceiptPayload, widthMm: 58 | 80) {
  const company = companyProfile();
  const safeWidth = widthMm === 58 ? 47 : 72;
  const outerPadding = widthMm === 58 ? 2.2 : 3;
  const logoDataUrl = fileDataUrl(company.logoPath);
  const websiteUrl = company.websiteUrl?.trim() || '';
  const footerMessage = company.receiptFooterMessage?.trim() || 'شكراً لثقتك بنا — احتفظ بالفاتورة لتحصل على عروض الزيارة القادمة';
  const compactDate = formatDate(payload.createdAt);
  const qrDataUrl = websiteUrl ? await QRCode.toDataURL(websiteUrl, { margin: 0, width: 164, color: { dark: '#000000', light: '#ffffff' } }) : '';
  const trackingQrHtml = await buildTrackingQrBlock(payload.publicTrackingCode);
  const itemRows = payload.lines
    .map((line) => {
      const qty = Number(line.qty || 0);
      const unitPrice = Number(line.price || 0);
      const totalPrice = Number(line.lineTotal || 0);
      const unitLine = `${qty} × ${money(unitPrice)}`;
      return `
        <div class="item-row">
          <div class="item-name">${escapeHtml(line.name)}</div>
          ${line.sku ? `<div class="item-sku">${escapeHtml(line.sku)}</div>` : ''}
          <div class="item-meta"><span>${escapeHtml(unitLine)}</span><strong>${escapeHtml(money(totalPrice))}</strong></div>
        </div>`;
    })
    .join('');

  const paymentRows = payload.payments
    .map((payment) => `<div class="kv"><span>${escapeHtml(paymentLabel(payment.method))}</span><strong>${escapeHtml(money(payment.amount))}</strong></div>`)
    .join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(`فاتورة ${payload.invoiceNo}`)}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 0; }
    html, body { width: ${widthMm}mm; margin: 0; padding: 0; background: #fff; color: #000; }
    body { display: flex; justify-content: center; font-family: "Segoe UI", Tahoma, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    * { box-sizing: border-box; }
    .receipt { width: ${safeWidth}mm; padding: ${outerPadding}mm 0 ${outerPadding + 0.8}mm; font-size: ${widthMm === 58 ? '10.3px' : '11.4px'}; line-height: 1.45; font-weight: 700; overflow: hidden; }
    .brand { text-align: center; padding-bottom: 1.8mm; border-bottom: 1px dashed #000; }
    .brand-logo { display: block; width: ${widthMm === 58 ? '13mm' : '16mm'}; height: auto; margin: 0 auto 1mm; object-fit: contain; }
    .brand-name { font-size: ${widthMm === 58 ? '15px' : '17px'}; font-weight: 900; letter-spacing: .02em; }
    .brand-sub { font-size: ${widthMm === 58 ? '9.4px' : '10.2px'}; font-weight: 700; color: #111; margin-top: .8mm; }
    .doc-head { text-align: center; padding: 1.8mm 0 1.2mm; }
    .doc-title { font-size: ${widthMm === 58 ? '12.6px' : '13.8px'}; font-weight: 900; }
    .doc-no { font-size: ${widthMm === 58 ? '10px' : '10.6px'}; margin-top: .6mm; }
    .panel { border: 1px solid #000; border-radius: 2.2mm; padding: 1.7mm 1.9mm; margin-top: 1.6mm; }
    .kv { display: flex; align-items: start; justify-content: space-between; gap: 3mm; padding: .7mm 0; }
    .kv span:last-child, .kv strong:last-child { text-align: left; }
    .kv strong { font-weight: 900; }
    .muted { font-size: ${widthMm === 58 ? '9.1px' : '9.8px'}; color: #111; font-weight: 700; }
    .section-title { font-size: ${widthMm === 58 ? '10.2px' : '10.8px'}; font-weight: 900; margin: 1.8mm 0 1.2mm; }
    .items { border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 1mm 0; margin: 1.6mm 0; }
    .item-row { padding: 1.2mm 0; border-bottom: 1px dotted #777; }
    .item-row:last-child { border-bottom: 0; }
    .item-name { font-weight: 900; font-size: ${widthMm === 58 ? '10.4px' : '11.2px'}; overflow-wrap: anywhere; }
    .item-sku { margin-top: .3mm; font-size: ${widthMm === 58 ? '8.8px' : '9.3px'}; color: #222; font-weight: 700; direction: ltr; text-align: left; }
    .item-meta { display: flex; justify-content: space-between; gap: 2.5mm; margin-top: .6mm; font-size: ${widthMm === 58 ? '9.6px' : '10.1px'}; }
    .totals { margin-top: 1.4mm; }
    .totals .kv { padding: .9mm 0; }
    .totals .grand { border-top: 1.6px solid #000; margin-top: .9mm; padding-top: 1.3mm; font-size: ${widthMm === 58 ? '12px' : '13px'}; }
    .footer-message { text-align: center; margin-top: 1.8mm; padding-top: 1.6mm; border-top: 1px dashed #000; font-size: ${widthMm === 58 ? '9.5px' : '10px'}; line-height: 1.6; }
    .qr-wrap { text-align: center; margin-top: 1.6mm; }
    .qr-label { font-size: ${widthMm === 58 ? '8.6px' : '9px'}; margin-top: .8mm; direction: ltr; text-align: center; overflow-wrap: anywhere; }
    .thanks { text-align: center; font-size: ${widthMm === 58 ? '8.8px' : '9.3px'}; color: #222; margin-top: 1mm; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="brand">
      ${logoDataUrl ? `<img class="brand-logo" src="${logoDataUrl}" alt="logo" />` : ''}
      <div class="brand-name">${escapeHtml(payload.storeName || company.companyName)}</div>
      ${payload.storeAddress ? `<div class="brand-sub">${escapeHtml(payload.storeAddress)}</div>` : ''}
      ${payload.storePhone ? `<div class="brand-sub">${escapeHtml(payload.storePhone)}</div>` : ''}
    </div>
    <div class="doc-head">
      <div class="doc-title">فاتورة بيع</div>
      <div class="doc-no">${escapeHtml(payload.invoiceNo)}</div>
    </div>

    <div class="panel">
      <div class="kv"><span>التاريخ</span><strong>${escapeHtml(compactDate)}</strong></div>
      <div class="kv"><span>الكاشير</span><strong>${escapeHtml(payload.cashierName || '-')}</strong></div>
      <div class="kv"><span>العميل</span><strong>${escapeHtml(payload.customerName || 'بيع سريع')}</strong></div>
      ${payload.customerPhone ? `<div class="kv"><span>الهاتف</span><strong>${escapeHtml(payload.customerPhone)}</strong></div>` : ''}
    </div>

    <div class="section-title">الأصناف</div>
    <div class="items">${itemRows}</div>

    <div class="section-title">الدفع</div>
    <div class="panel">${paymentRows}</div>

    <div class="totals">
      <div class="kv"><span>الإجمالي قبل الخصم</span><strong>${escapeHtml(money(payload.subtotal))}</strong></div>
      <div class="kv"><span>الخصم</span><strong>${escapeHtml(money(payload.discountTotal))}</strong></div>
      ${payload.taxTotal ? `<div class="kv"><span>الضريبة</span><strong>${escapeHtml(money(payload.taxTotal))}</strong></div>` : ''}
      <div class="kv grand"><span>الصافي</span><strong>${escapeHtml(money(payload.total))}</strong></div>
    </div>

    ${payload.notes ? `<div class="panel muted">${escapeHtml(payload.notes)}</div>` : ''}

    <div class="footer-message">${escapeHtml(footerMessage)}</div>
    ${websiteUrl ? `<div class="qr-wrap"><img alt="qr" src="${qrDataUrl}" style="width:18mm;height:18mm;display:block;margin:0 auto" /><div class="qr-label">${escapeHtml(websiteUrl)}</div></div>` : ''}
    ${trackingQrHtml}
    <div class="thanks">شكراً لثقتك — نتشرف بزيارتك القادمة</div>
  </div>
</body>
</html>`;
}

export function buildPurchaseA4(payload: PurchaseDetailsPayload) {
  const rows = renderA4Table(
    ['الصنف', 'SKU', 'الكمية', 'التكلفة', 'الإجمالي'],
    payload.lines.map((line) => [
      escapeHtml(line.name),
      escapeHtml(line.sku),
      escapeHtml(line.qty),
      escapeHtml(money(line.cost)),
      escapeHtml(money(line.lineTotal))
    ]),
    [2, 3, 4]
  );
  const payments = renderA4Table(
    ['الطريقة', 'القيمة', 'المرجع', 'التاريخ'],
    payload.payments.length
      ? payload.payments.map((payment) => [
          escapeHtml(paymentLabel(payment.method)),
          escapeHtml(money(payment.amount)),
          escapeHtml(payment.referenceCode || payment.cashboxId || payment.walletId || '—'),
          escapeHtml(formatDate(payment.createdAt))
        ])
      : [['لا توجد دفعات مسجلة', '', '', '']],
    [1]
  );
  return a4Shell('فاتورة شراء', {
    badge: 'شراء',
    meta: [`رقم المستند: ${payload.header.docNo}`, `التاريخ: ${formatDate(payload.header.createdAt)}`, `الحالة: ${payload.header.status}`],
    summaryCards: [
      { title: 'المورد', value: payload.header.partyName, note: payload.header.phone || payload.header.whatsapp || '—' },
      { title: 'الترحيل', value: formatDate(payload.header.postedAt || payload.header.createdAt), note: payload.header.notes || 'بدون ملاحظات' }
    ],
    bodyHtml: `
      <div class="section"><h2 class="section-title">الأصناف</h2>${rows}</div>
      <div class="section"><h2 class="section-title">السداد</h2>${payments}</div>
      <div class="totals-box">
        <div class="row"><span>الإجمالي قبل الخصم</span><span>${escapeHtml(money(payload.header.subtotal))}</span></div>
        <div class="row"><span>الخصم</span><span>${escapeHtml(money(payload.header.discountTotal))}</span></div>
        <div class="row"><span>الضريبة</span><span>${escapeHtml(money(payload.header.taxTotal))}</span></div>
        <div class="row grand"><span>الإجمالي النهائي</span><span>${escapeHtml(money(payload.header.total))}</span></div>
      </div>
    `
  });
}

export function buildPurchaseThermal(payload: PurchaseDetailsPayload, widthMm: 58 | 80) {
  const items = renderThermalTable(
    ['الصنف', 'الكمية', 'الإجمالي'],
    payload.lines.map((line) => [escapeHtml(line.name), escapeHtml(line.qty), escapeHtml(money(line.lineTotal))]),
    widthMm
  );
  const payments = renderThermalTable(
    ['الدفع', '', 'القيمة'],
    (payload.payments.length ? payload.payments : [{ method: 'credit', amount: 0, createdAt: '', id: '', referenceCode: 'لا توجد دفعات' }]).map((payment) => [
      escapeHtml(payment.referenceCode === 'لا توجد دفعات' ? 'لا توجد دفعات' : paymentLabel(payment.method)),
      '',
      payment.referenceCode === 'لا توجد دفعات' ? '—' : escapeHtml(money(payment.amount))
    ]),
    widthMm
  );
  return thermalShell('فاتورة شراء', {
    widthMm,
    subtitle: 'إيصال شراء',
    metaLines: [payload.header.docNo, formatDate(payload.header.createdAt)],
    headerChip: payload.header.partyName,
    keyValues: [
      { label: 'الحالة', value: payload.header.status },
      { label: 'الهاتف', value: payload.header.phone || payload.header.whatsapp || '—' }
    ],
    bodyHtml: `${items}<div class="divider"></div>${payments}`,
    totals: [
      { label: 'قبل الخصم', value: money(payload.header.subtotal) },
      { label: 'الخصم', value: money(payload.header.discountTotal) },
      { label: 'الضريبة', value: money(payload.header.taxTotal) },
      { label: 'الإجمالي', value: money(payload.header.total), strong: true }
    ],
    note: payload.header.notes || null,
    footerNote: 'مستند شراء داخلي'
  });
}

export function buildSupplierStatementA4(payload: SupplierStatementPayload) {
  const ledger = payload.ledger ?? [];
  const purchases = payload.purchases ?? [];
  const ledgerTable = renderA4Table(
    ['التاريخ', 'النوع', 'المبلغ', 'الرصيد بعد القيد', 'المرجع'],
    ledger.length
      ? ledger.map((row: SupplierLedgerEntry) => [
          escapeHtml(formatDate(row.createdAt)),
          escapeHtml(row.entryType),
          escapeHtml(money(row.amount)),
          escapeHtml(money(row.balanceAfter)),
          escapeHtml(row.refType || row.refId || '—')
        ])
      : [['لا توجد قيود', '', '', '', '']],
    [2, 3]
  );
  const purchaseTable = renderA4Table(
    ['الرقم', 'الحالة', 'الإجمالي', 'التاريخ'],
    purchases.length
      ? purchases.map((row) => [escapeHtml(row.purchaseNo), escapeHtml(row.status), escapeHtml(money(row.total)), escapeHtml(formatDate(row.createdAt))])
      : [['لا توجد فواتير شراء', '', '', '']],
    [2]
  );
  return a4Shell('كشف حساب مورد', {
    badge: 'مورد',
    meta: [`${payload.supplier.name}`, `الكود: ${payload.supplier.code}`, `الرصيد الحالي: ${money(payload.supplier.balance)}`],
    summaryCards: [
      { title: 'الهاتف', value: payload.supplier.phone || payload.supplier.whatsapp || '—', note: payload.supplier.createdAt ? `تم الإنشاء: ${formatDate(payload.supplier.createdAt)}` : undefined },
      { title: 'عدد القيود', value: String(ledger.length), note: `عدد الفواتير: ${purchases.length}` }
    ],
    bodyHtml: `<div class="section"><h2 class="section-title">الأستاذ</h2>${ledgerTable}</div><div class="section"><h2 class="section-title">فواتير الشراء</h2>${purchaseTable}</div>`
  });
}

export function buildSupplierStatementThermal(payload: SupplierStatementPayload, widthMm: 58 | 80) {
  const recentLedger = (payload.ledger ?? []).slice(0, widthMm === 58 ? 6 : 10);
  const body = renderThermalTable(
    ['النوع', 'المبلغ', 'الرصيد'],
    (recentLedger.length ? recentLedger : [{ entryType: 'لا توجد قيود', amount: 0, balanceAfter: payload.supplier.balance } as SupplierLedgerEntry]).map((row) => [
      escapeHtml(row.entryType),
      escapeHtml(row.entryType === 'لا توجد قيود' ? '—' : money(row.amount)),
      escapeHtml(row.entryType === 'لا توجد قيود' ? money(payload.supplier.balance) : money(row.balanceAfter))
    ]),
    widthMm
  );
  return thermalShell('كشف حساب مورد', {
    widthMm,
    subtitle: 'ملخص المورد',
    metaLines: [payload.supplier.name, `الكود: ${payload.supplier.code}`],
    headerChip: `الرصيد ${money(payload.supplier.balance)}`,
    keyValues: [
      { label: 'الهاتف', value: payload.supplier.phone || payload.supplier.whatsapp || '—' },
      { label: 'القيود المعروضة', value: String(recentLedger.length) }
    ],
    bodyHtml: body,
    footerNote: 'للتفاصيل الكاملة استخدم ملف PDF أو الطباعة A4'
  });
}

export function buildArchiveDocumentA4(docType: string, detail: ArchiveDocumentDetail) {
  const header = detail.header ?? {
    id: '-',
    docNo: '-',
    total: 0,
    status: '-',
    createdAt: new Date().toISOString(),
    partyName: '-'
  };
  const lines = detail.lines ?? [];
  const payments = detail.payments ?? [];
  const lineTable = renderA4Table(
    ['الصنف', 'SKU', 'الكمية', 'السعر/التكلفة', 'الخصم', 'الإجمالي'],
    lines.length
      ? lines.map((line: ArchiveDocumentLine) => [
          escapeHtml(line.name),
          escapeHtml(line.sku || '-'),
          escapeHtml(line.qty),
          escapeHtml(money(line.price ?? line.cost ?? 0)),
          escapeHtml(money(line.discountTotal || 0)),
          escapeHtml(money(line.lineTotal))
        ])
      : [['لا توجد بنود', '', '', '', '', '']],
    [2, 3, 4, 5]
  );
  const paymentTable = renderA4Table(
    ['الطريقة', 'القيمة', 'المرجع'],
    payments.length
      ? payments.map((payment: ArchiveDocumentPayment) => [
          escapeHtml(paymentLabel(payment.method)),
          escapeHtml(money(payment.amount)),
          escapeHtml(payment.referenceCode || payment.walletId || payment.terminalId || payment.cashboxId || '—')
        ])
      : [['لا توجد مدفوعات', '', '']],
    [1]
  );
  return a4Shell(documentTypeLabel(docType), {
    badge: 'أرشيف',
    meta: [`رقم المستند: ${header.docNo}`, `التاريخ: ${formatDate(header.createdAt)}`, `الحالة: ${header.status}`],
    summaryCards: [
      { title: 'الطرف', value: header.partyName, note: header.phone || header.whatsapp || '—' },
      { title: 'إجمالي المستند', value: money(header.total), note: header.notes || 'بدون ملاحظات' }
    ],
    bodyHtml: `<div class="section"><h2 class="section-title">البنود</h2>${lineTable}</div><div class="section"><h2 class="section-title">الدفع</h2>${paymentTable}</div>`
  });
}

export function buildArchiveDocumentThermal(docType: string, detail: ArchiveDocumentDetail, widthMm: 58 | 80) {
  const header = detail.header ?? {
    id: '-',
    docNo: '-',
    total: 0,
    status: '-',
    createdAt: new Date().toISOString(),
    partyName: '-'
  };
  const lines = detail.lines ?? [];
  const payments = detail.payments ?? [];
  const body = `${renderThermalTable(
    ['الصنف', 'الكمية', 'الإجمالي'],
    (lines.length ? lines : [{ name: 'لا توجد بنود', qty: 0, lineTotal: 0 } as ArchiveDocumentLine]).map((line) => [
      escapeHtml(line.name),
      escapeHtml(line.name === 'لا توجد بنود' ? '—' : line.qty),
      escapeHtml(line.name === 'لا توجد بنود' ? '—' : money(line.lineTotal))
    ]),
    widthMm
  )}${payments.length ? `<div class="divider"></div>${renderThermalTable(
    ['الدفع', '', 'القيمة'],
    payments.map((payment) => [escapeHtml(paymentLabel(payment.method)), '', escapeHtml(money(payment.amount))]),
    widthMm
  )}` : ''}`;
  return thermalShell(documentTypeLabel(docType), {
    widthMm,
    subtitle: documentTypeLabel(docType),
    metaLines: [header.docNo, formatDate(header.createdAt)],
    headerChip: header.partyName,
    keyValues: [
      { label: 'الحالة', value: header.status },
      { label: 'الإجمالي', value: money(header.total) }
    ],
    bodyHtml: body,
    note: header.notes || null,
    footerNote: 'نسخة مختصرة من المستند المؤرشف'
  });
}

export function buildArchiveOverviewA4(documents: InvoiceArchiveDocumentRow[]) {
  const table = renderA4Table(
    ['النوع', 'الرقم', 'الطرف', 'الإجمالي', 'الحالة', 'التاريخ'],
    documents.length
      ? documents.map((row) => [
          escapeHtml(documentTypeLabel(row.docType)),
          escapeHtml(row.docNo),
          escapeHtml(row.partyName),
          escapeHtml(money(row.total)),
          escapeHtml(row.status),
          escapeHtml(formatDate(row.createdAt))
        ])
      : [['لا توجد مستندات', '', '', '', '', '']],
    [3]
  );
  return a4Shell('أرشيف المستندات', {
    badge: 'أرشيف',
    meta: [`عدد السجلات: ${documents.length}`, `تاريخ الطباعة: ${formatDate(new Date().toISOString())}`],
    bodyHtml: `<div class="section">${table}</div>`
  });
}

export function buildArchiveOverviewThermal(documents: InvoiceArchiveDocumentRow[], widthMm: 58 | 80) {
  const body = renderThermalTable(
    ['الرقم', 'النوع', 'الإجمالي'],
    (documents.length ? documents.slice(0, widthMm === 58 ? 8 : 14) : [{ docNo: 'لا توجد مستندات', docType: '', total: 0 } as InvoiceArchiveDocumentRow]).map((row) => [
      escapeHtml(row.docNo),
      escapeHtml(row.docNo === 'لا توجد مستندات' ? '—' : documentTypeLabel(row.docType)),
      escapeHtml(row.docNo === 'لا توجد مستندات' ? '—' : money(row.total))
    ]),
    widthMm
  );
  return thermalShell('أرشيف المستندات', {
    widthMm,
    subtitle: 'ملخص الأرشيف',
    metaLines: [`عدد السجلات: ${documents.length}`],
    bodyHtml: body,
    footerNote: 'للنسخة الكاملة استخدم الطباعة A4'
  });
}

export function buildBarcodeSheetA4(payload: BarcodeSheetPrintPayload) {
  return a4Shell('ملصقات الباركود', {
    badge: 'باركود',
    meta: [`عدد الملصقات: ${payload.labels.length}`],
    bodyHtml: `<div class="labels-grid">${payload.labels.map((label) => `
      <div class="label-card">
        <div>
          <div class="name">${escapeHtml(label.productName)}</div>
          <div class="meta">${escapeHtml(label.sku)}</div>
        </div>
        <div>
          <svg data-barcode="${escapeHtml(label.barcode)}"></svg>
          <div class="meta" style="text-align:center">${escapeHtml(label.barcode)}</div>
          <div style="text-align:center;font-weight:900;margin-top:1mm">${escapeHtml(money(label.price))}</div>
        </div>
      </div>`).join('')}</div>${barcodeRuntime()}`
  });
}

export function buildBarcodeSheetThermal(payload: BarcodeSheetPrintPayload, widthMm: 58 | 80) {
  return thermalShell('ملصقات الباركود', {
    widthMm,
    subtitle: 'باركود حراري',
    metaLines: [`عدد الملصقات: ${payload.labels.length}`],
    bodyHtml: `${payload.labels.map((label) => `
      <div class="stack-card">
        <div class="title">${escapeHtml(label.productName)}</div>
        <div class="meta">${escapeHtml(label.sku)}</div>
        <div class="barcode-box"><svg data-barcode="${escapeHtml(label.barcode)}"></svg></div>
        <div class="meta">${escapeHtml(label.barcode)}</div>
        <div class="center" style="font-weight:900;margin-top:1mm">${escapeHtml(money(label.price))}</div>
      </div>`).join('')}${barcodeRuntime()}`,
    footerNote: 'تأكد من اختيار ورق الباركود المناسب قبل الطباعة'
  });
}

export function buildPerfumeLabelThermal(payload: PerfumeLabelPrintPayload, widthMm: 58 | 80) {
  return thermalShell(`ليبل ${payload.perfumeName}`, {
    widthMm,
    subtitle: 'ملصق عطر',
    bodyHtml: `<div class="label-card">
      <div>
        <div class="center" style="font-size:10px;font-weight:800">${escapeHtml(payload.brandName || companyProfile().companyName)}</div>
        <div class="title">${escapeHtml(payload.perfumeName)}</div>
        <div class="sub">${escapeHtml(payload.sizeLabel)}</div>
      </div>
      <div>
        <div class="barcode-box"><svg data-barcode="${escapeHtml(payload.barcode)}"></svg></div>
        <div class="center" style="font-size:10.5px;font-weight:800">${escapeHtml(payload.barcode)}</div>
      </div>
      <div class="meta-row"><span>Batch</span><span>${escapeHtml(payload.batchNo)}</span></div>
      ${payload.price != null ? `<div style="text-align:left;font-size:${widthMm === 58 ? 12 : 13}px;font-weight:900">${escapeHtml(money(payload.price))}</div>` : ''}
    </div>${barcodeRuntime()}`
  });
}

export function buildPerfumeLabelA4(payload: PerfumeLabelPrintPayload) {
  return a4Shell('ليبل عطر', {
    badge: 'ليبل',
    meta: [payload.perfumeName, payload.sizeLabel],
    bodyHtml: `<div class="labels-grid"><div class="label-card"><div><div class="name">${escapeHtml(payload.perfumeName)}</div><div class="meta">${escapeHtml(payload.sizeLabel)}</div></div><div><svg data-barcode="${escapeHtml(payload.barcode)}"></svg><div class="meta" style="text-align:center">${escapeHtml(payload.barcode)}</div><div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-top:1mm"><span>Batch</span><span>${escapeHtml(payload.batchNo)}</span></div>${payload.price != null ? `<div style="text-align:left;font-weight:900;margin-top:2mm">${escapeHtml(money(payload.price))}</div>` : ''}</div></div></div>${barcodeRuntime()}`
  });
}

export async function buildRepairA4(payload: RepairOrderPrintPayload) {
  const trackingQrHtml = await buildTrackingQrBlock(payload.publicTrackingCode);
  return a4Shell('إيصال استلام صيانة', {
    badge: 'صيانة',
    meta: [`رقم الصيانة: ${payload.repairNo}`, `التاريخ: ${formatDate(payload.createdAt)}`, `الحالة: ${repairStatusLabel(payload.status)}`],
    summaryCards: [
      { title: 'العميل', value: payload.customerName, note: payload.customerPhone || '—' },
      { title: 'الجهاز', value: payload.deviceName, note: `التكلفة التقديرية: ${money(payload.estimatedCost)}` }
    ],
    bodyHtml: `<div class="note-box"><strong>وصف العطل:</strong><br />${escapeHtml(payload.issueDescription)}</div><div class="totals-box" style="margin-top:5mm"><div class="row"><span>العربون</span><span>${escapeHtml(money(payload.depositAmount))}</span></div><div class="row grand"><span>المتبقي</span><span>${escapeHtml(money(payload.remainingAmount))}</span></div></div>${trackingQrHtml}`
  });
}

export async function buildRepairThermal(payload: RepairOrderPrintPayload, widthMm: 58 | 80) {
  const trackingQrHtml = await buildTrackingQrBlock(payload.publicTrackingCode);
  return thermalShell('إيصال صيانة', {
    widthMm,
    subtitle: 'استلام صيانة',
    metaLines: [payload.repairNo, formatDate(payload.createdAt)],
    headerChip: payload.customerName,
    keyValues: [
      { label: 'الهاتف', value: payload.customerPhone || '—' },
      { label: 'الجهاز', value: payload.deviceName },
      { label: 'الحالة', value: repairStatusLabel(payload.status) }
    ],
    note: payload.issueDescription,
    totals: [
      { label: 'التكلفة التقديرية', value: money(payload.estimatedCost) },
      { label: 'العربون', value: money(payload.depositAmount) },
      { label: 'المتبقي', value: money(payload.remainingAmount), strong: true }
    ],
    bodyHtml: trackingQrHtml || undefined,
    footerNote: 'يرجى إبراز الإيصال عند الاستلام'
  });
}

export function buildWalletTransferA4(payload: WalletTransferPrintPayload) {
  return a4Shell('إيصال تحويل محفظة', {
    badge: 'محفظة',
    meta: [`التاريخ: ${formatDate(payload.createdAt)}`, `الاتجاه: ${transferDirectionLabel(payload.direction)}`],
    summaryCards: [
      { title: 'المحفظة', value: payload.walletName },
      { title: 'الدرج', value: payload.cashboxName }
    ],
    bodyHtml: `<div class="totals-box"><div class="row"><span>القيمة</span><span>${escapeHtml(money(payload.amount))}</span></div><div class="row"><span>العمولة</span><span>${escapeHtml(money(payload.commissionAmount))}</span></div><div class="row grand"><span>الصافي</span><span>${escapeHtml(money(payload.netAmount))}</span></div></div>${payload.note ? `<div class="note-box"><strong>ملاحظة:</strong><br />${escapeHtml(payload.note)}</div>` : ''}`
  });
}

export function buildWalletTransferThermal(payload: WalletTransferPrintPayload, widthMm: 58 | 80) {
  return thermalShell('إيصال تحويل محفظة', {
    widthMm,
    subtitle: 'تحويل محفظة',
    metaLines: [formatDate(payload.createdAt)],
    keyValues: [
      { label: 'المحفظة', value: payload.walletName },
      { label: 'الدرج', value: payload.cashboxName },
      { label: 'الاتجاه', value: transferDirectionLabel(payload.direction) }
    ],
    totals: [
      { label: 'القيمة', value: money(payload.amount) },
      { label: 'العمولة', value: money(payload.commissionAmount) },
      { label: 'الصافي', value: money(payload.netAmount), strong: true }
    ],
    note: payload.note || null
  });
}

export function buildDrawerSettlementA4(payload: DrawerSettlementPrintPayload) {
  return a4Shell('إيصال تسوية درج', {
    badge: 'درج',
    meta: [`الدرج: ${payload.cashboxName}`, `الإغلاق: ${formatDate(payload.closedAt)}`],
    bodyHtml: `<div class="totals-box"><div class="row"><span>الرصيد الافتتاحي</span><span>${escapeHtml(money(payload.openingAmount))}</span></div><div class="row"><span>المتوقع</span><span>${escapeHtml(money(payload.expectedAmount))}</span></div><div class="row"><span>الفعلي</span><span>${escapeHtml(money(payload.closingAmount))}</span></div><div class="row grand"><span>الفرق</span><span>${escapeHtml(money(payload.differenceAmount))}</span></div></div>`
  });
}

export function buildDrawerSettlementThermal(payload: DrawerSettlementPrintPayload, widthMm: 58 | 80) {
  return thermalShell('إيصال تسوية درج', {
    widthMm,
    subtitle: 'تسوية درج',
    metaLines: [payload.cashboxName, formatDate(payload.closedAt)],
    totals: [
      { label: 'الافتتاحي', value: money(payload.openingAmount) },
      { label: 'المتوقع', value: money(payload.expectedAmount) },
      { label: 'الفعلي', value: money(payload.closingAmount) },
      { label: 'الفرق', value: money(payload.differenceAmount), strong: true }
    ],
    footerNote: 'تم إغلاق الجلسة بنجاح'
  });
}
