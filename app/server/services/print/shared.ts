import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { db } from '../../db/database.js';
import type {
  PrintConfigSetting,
  PrintDocumentKind,
  PrintProfile,
  PrintTemplateName,
  WalletTransferDirection
} from '../../../shared/types/ipc.js';

export type SettingsJsonRow = { value_json?: string; valueJson?: string } | undefined;

export type CompanyProfile = {
  companyName: string;
  branchName: string;
  phone: string;
  address: string;
  logoPath: string;
  websiteUrl: string;
  receiptFooterMessage: string;
};

export type ResolvedPrintConfig = {
  defaultPrinterName: string | null;
  silent: boolean;
  copies: number;
  profiles: Partial<Record<PrintDocumentKind | 'barcode-sheet-thermal', PrintProfile>>;
};

export type MetricRow = { label: string; value: string; strong?: boolean };
export type KeyValueRow = { label: string; value: string };

export type A4ShellOptions = {
  badge?: string;
  meta?: string[];
  summaryCards?: Array<{ title: string; value: string; note?: string }>;
  bodyHtml: string;
  footerNote?: string;
};

export type ThermalShellOptions = {
  subtitle: string;
  metaLines?: string[];
  headerChip?: string;
  keyValues?: KeyValueRow[];
  bodyHtml?: string;
  totals?: MetricRow[];
  note?: string | null;
  footerNote?: string;
  widthMm: 58 | 80;
};

const DEFAULT_PRINT_CONFIG: ResolvedPrintConfig = {
  defaultPrinterName: null,
  silent: true,
  copies: 1,
  profiles: {
    'sale-receipt': 'thermal80',
    'purchase-invoice': 'A4',
    'supplier-statement': 'A4',
    'archive-document': 'A4',
    'archive-overview': 'A4',
    'barcode-sheet': 'A4',
    'barcode-sheet-thermal': 'thermal80',
    'perfume-label': 'thermal58',
    'repair-order': 'thermal80',
    'wallet-transfer': 'thermal80',
    'drawer-settlement': 'thermal80'
  }
};

const require = createRequire(import.meta.url);
let barcodeScriptCache: string | null = null;

export function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function money(value: number) {
  return new Intl.NumberFormat('ar-EG', {
    style: 'currency',
    currency: 'EGP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

export function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ar-EG');
  } catch {
    return String(value);
  }
}

export function companyProfile(): CompanyProfile {
  const generalRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'app.general'`).get() as SettingsJsonRow;
  const profileRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'company.profile'`).get() as SettingsJsonRow;
  const printRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'print.config'`).get() as SettingsJsonRow;
  const general = generalRow?.valueJson ? JSON.parse(generalRow.valueJson) : generalRow?.value_json ? JSON.parse(generalRow.value_json) : {};
  const profile = profileRow?.valueJson ? JSON.parse(profileRow.valueJson) : profileRow?.value_json ? JSON.parse(profileRow.value_json) : {};
  const printConfig = printRow?.valueJson ? JSON.parse(printRow.valueJson) : printRow?.value_json ? JSON.parse(printRow.value_json) : {};
  return {
    companyName: profile.companyName || general.companyName || 'DAMAN POS',
    branchName: profile.branchName || 'الفرع الرئيسي',
    phone: profile.phone || '',
    address: profile.address || '',
    logoPath: profile.logoPath || '',
    websiteUrl: profile.websiteUrl || printConfig.websiteUrl || '',
    receiptFooterMessage: printConfig.receiptFooterMessage || 'شكراً لثقتك بنا — احتفظ بالفاتورة لتحصل على عروض الزيارة القادمة'
  };
}

export function fileDataUrl(filePath: string | null | undefined) {
  if (!filePath) return '';
  try {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) return '';
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const base64 = fs.readFileSync(resolved).toString('base64');
    return `data:${mime};base64,${base64}`;
  } catch {
    return '';
  }
}

export function getPrintConfig(): ResolvedPrintConfig {
  const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'print.config'`).get() as SettingsJsonRow;
  const parsed = row?.valueJson ? JSON.parse(row.valueJson) : row?.value_json ? JSON.parse(row.value_json) : {};
  const input = (parsed && typeof parsed === 'object' ? parsed : {}) as PrintConfigSetting;
  return {
    defaultPrinterName: typeof input.defaultPrinterName === 'string' && input.defaultPrinterName.trim() ? input.defaultPrinterName.trim() : null,
    silent: input.silent !== false,
    copies: Math.max(1, Number(input.copies || 1) || 1),
    profiles: {
      ...DEFAULT_PRINT_CONFIG.profiles,
      ...(input.profiles || {})
    }
  };
}

export function resolveProfile(kind: PrintDocumentKind, inputProfile?: PrintProfile | null, paperType?: 'A4' | 'thermal80') {
  if (inputProfile) return inputProfile;
  const config = getPrintConfig();
  if (kind === 'barcode-sheet' && paperType === 'thermal80') return config.profiles['barcode-sheet-thermal'] || 'thermal80';
  return config.profiles[kind] || DEFAULT_PRINT_CONFIG.profiles[kind] || 'thermal80';
}

export function isA4(profile: PrintProfile) {
  return profile === 'A4';
}

export function thermalWidth(profile: PrintProfile) {
  return profile === 'thermal58' ? 58 : 80;
}

export function paymentLabel(method: string) {
  const map: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    wallet: 'محفظة',
    transfer: 'تحويل',
    credit: 'آجل',
    mixed: 'مختلط'
  };
  return map[method] || method;
}

export function transferDirectionLabel(direction: WalletTransferDirection) {
  return direction === 'cash_in' ? 'شحن من الدرج إلى المحفظة' : 'سحب من المحفظة إلى الدرج';
}

export function documentTypeLabel(docType: string) {
  const map: Record<string, string> = {
    sale: 'فاتورة بيع',
    purchase: 'فاتورة شراء',
    return: 'مرتجع بيع',
    supplier_return: 'مرتجع مورد'
  };
  return map[docType] || 'مستند';
}

export function renderKeyValueRows(rows: KeyValueRow[]) {
  return `<div class="kv-list">${rows
    .map((row) => `<div class="kv-row"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(row.value)}</strong></div>`)
    .join('')}</div>`;
}

export function renderMetricRows(rows: MetricRow[]) {
  return `<div class="metrics">${rows
    .map((row) => `<div class="metric ${row.strong ? 'strong' : ''}"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(row.value)}</strong></div>`)
    .join('')}</div>`;
}

export function renderThermalTable(headers: string[], rows: string[][], widthMm: 58 | 80) {
  const colTemplate = headers.map((_, index) => (index === 0 ? '2fr' : '1fr')).join(' ');
  return `<div class="mini-table mini-table-${widthMm}"><div class="mini-head" style="grid-template-columns:${colTemplate}">${headers.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>${rows
    .map((row) => `<div class="mini-row" style="grid-template-columns:${colTemplate}">${row.map((cell) => `<span>${cell}</span>`).join('')}</div>`)
    .join('')}</div>`;
}

export function renderA4Table(headers: string[], rows: string[][], numericCols: number[] = []) {
  return `<table class="doc-table"><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((cell, index) => `<td class="${numericCols.includes(index) ? 'num' : ''}">${cell}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

export function barcodeRuntime() {
  if (!barcodeScriptCache) {
    const barcodePath = require.resolve('jsbarcode/dist/JsBarcode.all.min.js');
    barcodeScriptCache = fs.readFileSync(barcodePath, 'utf8');
  }
  return `<script>${barcodeScriptCache}</script>
<script>
  window.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('svg[data-barcode]').forEach((node) => {
      try {
        const value = node.getAttribute('data-barcode') || '';
        JsBarcode(node, value, {
          format: 'CODE128',
          displayValue: false,
          margin: 0,
          height: 38,
          width: 1.3,
          fontOptions: 'bold'
        });
      } catch (error) {
        console.error('Barcode render failed', error);
      }
    });
  });
</script>`;
}

export function a4Shell(title: string, options: A4ShellOptions) {
  const profile = companyProfile();
  const logoDataUrl = fileDataUrl(profile.logoPath);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm 11mm 16mm; }
    html, body { margin: 0; padding: 0; background: #fff; color: #111; font-family: "Segoe UI", Tahoma, Arial, sans-serif; }
    * { box-sizing: border-box; }
    body { font-size: 12px; line-height: 1.6; }
    .page { min-height: 100vh; }
    .hero { display: grid; grid-template-columns: ${logoDataUrl ? '74px 1fr auto' : '1fr auto'}; gap: 14px; align-items: center; border: 1px solid #d7dbe7; border-radius: 18px; padding: 14px 18px; background: linear-gradient(135deg, #f8fbff, #f4f7fb); }
    .hero-logo { width: 74px; height: 74px; object-fit: contain; border-radius: 16px; border: 1px solid #e3e8f2; background: #fff; padding: 8px; }
    .hero-title { font-size: 24px; font-weight: 800; margin: 0; }
    .hero-sub { margin-top: 4px; font-size: 12px; color: #4c5a73; }
    .hero-meta { display: flex; gap: 8px; flex-wrap: wrap; justify-content: end; }
    .chip { border-radius: 999px; padding: 6px 12px; background: #111827; color: #fff; font-size: 11px; font-weight: 700; }
    .meta-chip { border-radius: 999px; padding: 6px 11px; background: #eef2ff; color: #312e81; font-size: 11px; font-weight: 700; }
    .summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
    .card { border: 1px solid #e3e8f2; border-radius: 16px; padding: 13px 14px; background: #fff; }
    .card-title { font-size: 11px; color: #64748b; margin-bottom: 4px; }
    .card-value { font-size: 16px; font-weight: 800; color: #111827; }
    .card-note { margin-top: 3px; color: #4b5563; font-size: 11px; }
    .section { margin-top: 14px; }
    .section-title { font-size: 14px; font-weight: 800; margin: 0 0 8px; color: #111827; }
    .doc-table { width: 100%; border-collapse: collapse; border: 1px solid #dbe3f1; border-radius: 12px; overflow: hidden; background: #fff; }
    .doc-table th { background: #eff4fb; color: #1f2937; font-size: 11px; font-weight: 800; padding: 9px 10px; border-bottom: 1px solid #dbe3f1; }
    .doc-table td { padding: 9px 10px; border-bottom: 1px solid #eef2f7; vertical-align: top; }
    .doc-table td.num { white-space: nowrap; text-align: left; }
    .doc-table tr:last-child td { border-bottom: 0; }
    .totals-box { margin-top: 14px; border: 1px solid #dbe3f1; border-radius: 16px; padding: 12px 14px; background: #fbfdff; }
    .totals-box .row { display: flex; justify-content: space-between; gap: 14px; padding: 7px 0; }
    .totals-box .row.grand { border-top: 1px dashed #c9d3e3; margin-top: 5px; padding-top: 10px; font-weight: 800; font-size: 14px; }
    .note-box { margin-top: 12px; border: 1px dashed #c7d2e0; border-radius: 14px; padding: 12px 14px; background: #fff; }
    .labels-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .label-card { border: 1px dashed #b9c4d6; border-radius: 14px; padding: 12px; min-height: 82px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; background: #fff; }
    .label-card .name { font-weight: 800; font-size: 13px; }
    .label-card .meta { color: #475569; font-size: 11px; }
    .footer-note { margin-top: 14px; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="page">
    <section class="hero">
      ${logoDataUrl ? `<img class="hero-logo" src="${logoDataUrl}" alt="logo" />` : ''}
      <div>
        <h1 class="hero-title">${escapeHtml(title)}</h1>
        <div class="hero-sub">${escapeHtml(profile.companyName)}${profile.branchName ? ` • ${escapeHtml(profile.branchName)}` : ''}</div>
      </div>
      <div class="hero-meta">
        ${options.badge ? `<span class="chip">${escapeHtml(options.badge)}</span>` : ''}
        ${(options.meta || []).map((item) => `<span class="meta-chip">${escapeHtml(item)}</span>`).join('')}
      </div>
    </section>
    ${options.summaryCards?.length ? `<section class="summary-grid">${options.summaryCards
      .map(
        (card) => `<div class="card"><div class="card-title">${escapeHtml(card.title)}</div><div class="card-value">${escapeHtml(card.value)}</div>${card.note ? `<div class="card-note">${escapeHtml(card.note)}</div>` : ''}</div>`
      )
      .join('')}</section>` : ''}
    <main>${options.bodyHtml}</main>
    ${options.footerNote ? `<div class="footer-note">${escapeHtml(options.footerNote)}</div>` : ''}
  </div>
</body>
</html>`;
}

export function thermalShell(title: string, options: ThermalShellOptions) {
  const fontSize = options.widthMm === 58 ? '10.2px' : '11.1px';
  const headerSize = options.widthMm === 58 ? '15.5px' : '17px';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: ${options.widthMm}mm auto; margin: 0; }
    html, body { width: ${options.widthMm}mm; margin: 0; padding: 0; background: #fff; color: #111; font-family: "Segoe UI", Tahoma, Arial, sans-serif; }
    * { box-sizing: border-box; }
    body { font-size: ${fontSize}; line-height: 1.55; }
    .receipt { padding: ${options.widthMm === 58 ? '2.5mm 2.4mm 3.4mm' : '3mm 3.2mm 4mm'}; }
    .title { font-size: ${headerSize}; font-weight: 900; text-align: center; }
    .sub { text-align: center; color: #4b5563; font-size: ${options.widthMm === 58 ? '9.2px' : '9.8px'}; margin-top: 0.6mm; }
    .chip { display: inline-flex; justify-content: center; align-items: center; width: 100%; margin-top: 1.5mm; padding: 1.1mm 1.4mm; border: 1px dashed #111; border-radius: 999px; font-size: ${options.widthMm === 58 ? '9px' : '9.5px'}; font-weight: 800; }
    .divider { border-top: 1px dashed #9aa6ba; margin: 2mm 0; }
    .kv-list, .metrics { display: flex; flex-direction: column; gap: 0.9mm; }
    .kv-row, .metric { display: flex; justify-content: space-between; gap: 2.2mm; }
    .metric.strong { font-weight: 900; font-size: ${options.widthMm === 58 ? '11.2px' : '12px'}; }
    .mini-table { display: flex; flex-direction: column; gap: 0; border: 1px solid #d6deea; border-radius: 10px; overflow: hidden; }
    .mini-head, .mini-row { display: grid; align-items: center; }
    .mini-head { background: #f4f7fb; font-size: ${options.widthMm === 58 ? '8.8px' : '9.1px'}; font-weight: 800; }
    .mini-head span, .mini-row span { padding: 1.1mm 1.2mm; border-left: 1px solid #e5ebf4; overflow-wrap: anywhere; }
    .mini-head span:last-child, .mini-row span:last-child { border-left: 0; }
    .mini-row { border-top: 1px solid #edf2f8; }
    .note-box { margin-top: 2mm; border: 1px dashed #9aa6ba; border-radius: 10px; padding: 1.8mm 1.9mm; }
    .footer { text-align: center; color: #475569; font-size: ${options.widthMm === 58 ? '8.8px' : '9.4px'}; }
    .stack-card { border: 1px dashed #c3cedd; border-radius: 12px; padding: 1.8mm; margin-top: 1.6mm; }
    .barcode-box { margin: 1.4mm 0; display: flex; justify-content: center; }
    .center { text-align: center; }
    .title + .sub { margin-top: 0.8mm; }
    .meta-row { display: flex; justify-content: space-between; gap: 2mm; margin-top: 1mm; font-size: ${options.widthMm === 58 ? '9.1px' : '9.6px'}; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="title">${escapeHtml(title)}</div>
    <div class="sub">${escapeHtml(options.subtitle)}</div>
    ${(options.metaLines || []).map((line) => `<div class="sub">${escapeHtml(line)}</div>`).join('')}
    ${options.headerChip ? `<div class="chip">${escapeHtml(options.headerChip)}</div>` : ''}
    ${options.keyValues?.length ? `<div class="divider"></div>${renderKeyValueRows(options.keyValues)}` : ''}
    ${options.bodyHtml ? `<div class="divider"></div>${options.bodyHtml}` : ''}
    ${options.totals?.length ? `<div class="divider"></div>${renderMetricRows(options.totals)}` : ''}
    ${options.note ? `<div class="note-box">${escapeHtml(options.note)}</div>` : ''}
    ${options.footerNote ? `<div class="divider"></div><div class="footer">${escapeHtml(options.footerNote)}</div>` : ''}
  </div>
</body>
</html>`;
}

export function profileTemplate(profile: PrintProfile): PrintTemplateName {
  return isA4(profile) ? 'invoiceA4.html' : profile === 'thermal58' ? 'receipt58.html' : 'receipt80.html';
}
