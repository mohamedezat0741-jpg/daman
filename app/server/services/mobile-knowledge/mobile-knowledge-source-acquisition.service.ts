// Mobile Knowledge — Source Acquisition Analyzer (Phase MKI-10B_FULL). Backend service only.
//
// Analyzes user/supplier source payloads (CSV / JSON / XLSX / saved HTML / TXT) into a NEUTRAL in-memory preview
// of candidate facts + suggested routes. It is READ-ONLY during analyze: it performs NO DB writes, NO network, NO
// scraping, NO filesystem access, NO image download, and generates NO facts without a source. Device resolution
// uses SELECT-only repository reads. Final persistence is APPROVE-GATED and routed ONLY through existing domain
// importers: the MKI-9D Accessory Fact Importer for accessory-intelligence facts. It NEVER creates/updates
// products, stock, price, POS/sales/purchases, cashbox/ledger/customer balances; NEVER sends WhatsApp/campaign/
// Telegram; and NEVER writes governed Compatibility Studio approval tables — governed compatibility remains the
// sole authority of Compatibility Studio. Price/stock/business columns are FLAGGED out-of-scope and never routed.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAccessoryFactImporterService } from './mobile-knowledge-accessory-fact-importer.service.js';
import { normalizeName } from './mobile-knowledge-normalize.js';

// Columns that must NEVER be persisted by this layer (money / stock / POS / messaging / product-id). Flagged, not routed.
const OUT_OF_SCOPE_COLUMN = /(^|_)(price|cost|wholesale|retail|msrp|stock|qty|quantity|inventory|reorder|sale|purchase|invoice|customer|balance|payment|cashbox|ledger|whatsapp|campaign|telegram|product_?id)($|_)/i;

// Conservative header dictionaries (normalized header -> semantic role). Ambiguity becomes needs_review, never a guess.
const DEVICE_BRAND_COLS = new Set(['brand', 'compatible_brand', 'device_brand', 'make']);
const DEVICE_MODEL_COLS = new Set(['model', 'compatible_model', 'device', 'device_model', 'model_fit']);
const ACCESSORY_TYPE_COLS = new Set(['accessory_type', 'type', 'part_type']);
const CONNECTOR_COLS = new Set(['connector', 'cable_type', 'usb', 'port']);
const WATTAGE_COLS = new Set(['wattage', 'charging_watts', 'watt', 'power']);
const STANDARD_COLS = new Set(['standard', 'charging_standard']);
const CASE_FAMILY_COLS = new Set(['case_family', 'case_fit_family']);
const SCREEN_FAMILY_COLS = new Set(['screen_family', 'screen_fit_family']);
const LENS_FAMILY_COLS = new Set(['lens_family', 'lens_fit_family']);
const REPAIR_FAMILY_COLS = new Set(['repair_part_family', 'part_family', 'repair_family']);
const NOTES_COLS = new Set(['notes', 'note', 'remark', 'remarks']);
const SKU_COLS = new Set(['supplier_sku', 'source_sku', 'sku']);

// Allowed MKI-9C accessory types (subset used by the mapper). Repair types are allowed but flagged needs_review.
const ACCESSORY_TYPES = new Set(['cable', 'charger', 'case', 'screen_protector', 'camera_lens_protector', 'earphones', 'power_bank', 'battery', 'back_cover', 'other']);
const REPAIRish = new Set(['display', 'charging_port', 'sim_tray', 'motherboard', 'speaker', 'microphone', 'other_repair_part']);

// Template canonical field (MKI-11A mapping) -> internal classifier role. Unknown targets are ignored.
const CANONICAL_TO_ROLE: Record<string, string> = {
  brand: 'brand', compatible_brand: 'brand', model: 'model', compatible_model: 'model', device: 'model',
  accessory_type: 'accessory_type', connector: 'connector', cable_type: 'connector', wattage: 'wattage',
  standard: 'standard', case_family: 'case_family', screen_family: 'screen_family', lens_family: 'lens_family',
  repair_part_family: 'repair_family', part_family: 'repair_family', part_type: 'repair_family', notes: 'notes',
  supplier_sku_external: 'sku', supplier_sku: 'sku',
  out_of_scope: '__out_of_scope__', ignored: '__ignored__', needs_review: '__needs_review__',
};

// Connector value synonyms -> normalized canonical token.
const CONNECTOR_CANON: Record<string, string> = {
  'usb-c': 'usb_c', 'usb c': 'usb_c', 'type-c': 'usb_c', 'type c': 'usb_c', typec: 'usb_c', usbc: 'usb_c', usb_c: 'usb_c',
  'micro usb': 'micro_usb', 'micro-usb': 'micro_usb', microusb: 'micro_usb', micro_usb: 'micro_usb',
  lightning: 'lightning',
};

export type SourceFileType = 'csv' | 'json' | 'xlsx' | 'saved_html' | 'txt' | 'unsupported';
export type RouteType = 'accessory_facts' | 'mobile_profile_facts' | 'compatibility_studio_review' | 'reject' | 'needs_review_only';

// Trust levels the caller may declare; mapped onto the MKI-9 source_kind enum + a base knowledge_status.
const TRUST_TO_KIND: Record<string, string> = {
  official_verified: 'official', supplier_verified: 'supplier', technician_verified: 'technician',
  manual_seed: 'manual_seed', imported_user_file: 'imported_csv', saved_html_extracted: 'saved_html',
  // raw MKI-9 kinds pass through as-is via resolveSourceKind()
};
const VERIFIABLE_TRUST = new Set(['official_verified', 'supplier_verified', 'manual_seed', 'official', 'supplier', 'manual_seed']);

interface AccessoryRequirementCandidate {
  mobileDeviceProfileId: string | null; deviceLabel: string; accessoryType: string; requirementKey: string;
  requirementValue: string; numericValue: number | null; matchRule: string; knowledgeStatus: string;
  confidenceScore: number; sourceKind: string; sourceRef: string | null; notes: string | null; mappingReason: string;
  // MKI-14C row-level provenance (diagnostics only; never persisted).
  rowIndex: number; supplierSku: string | null; brand: string | null; model: string | null;
}
// MKI-14C: per source-row diagnostic. rejectionCode is 'ok' when the row produced at least one resolved requirement.
export type RowRejectionCode = 'ok' | 'brand_not_found' | 'model_not_found' | 'ambiguous_model' | 'unsupported_accessory_type' | 'invalid_required_field';
interface RowDiagnostic {
  rowIndex: number; supplierSku: string | null; brand: string | null; model: string | null;
  accessoryTypeRaw: string | null; accessoryType: string; accessoryTypeUnsupported: boolean;
  resolvedProfileId: string | null; rejectionCode: RowRejectionCode; producedRequirementKeys: string[];
  // MKI-15: normalized key=value pairs the row produced (diagnostics/review display only; never persisted here).
  producedRequirements: Array<{ requirementKey: string; requirementValue: string }>;
}
interface CompatibilityFactCandidate {
  mobileDeviceProfileId: string | null; deviceLabel: string; factType: string; factKey: string; factValue: string;
  compatibilityScope: string; knowledgeStatus: string; confidenceScore: number; sourceKind: string; sourceRef: string | null; mappingReason: string;
}
interface SimpleCandidate { deviceLabel: string; detail: string; knowledgeStatus: string; mappingReason: string }

export interface SourceAcquisitionPreview {
  detectedType: SourceFileType;
  detectedColumns: string[];
  rowCount: number;
  deviceProfileCandidates: SimpleCandidate[];
  accessoryRequirementCandidates: AccessoryRequirementCandidate[];
  boxContentCandidates: SimpleCandidate[];
  fitmentDimensionCandidates: SimpleCandidate[];
  compatibilityFactCandidates: CompatibilityFactCandidate[];
  unknownColumns: string[];
  outOfScopeColumns: string[];
  conflicts: string[];
  safetyWarnings: string[];
  proposedRoutes: RouteType[];
  rowDiagnostics: RowDiagnostic[];
}

export interface AnalyzeSourceInput {
  sourceName?: string; sourceKind?: string; sourceRef?: string; fileName?: string; mimeType?: string;
  rawText?: string; base64?: string; rows?: unknown[]; nowMs?: number;
  // MKI-11A: optional supplier template mapping (supplier header -> canonical field). Overrides column classification.
  columnMapping?: Record<string, string>;
}
export interface AnalyzeSourceResult {
  ok: true; sessionId: string; expiresAt: string; preview: SourceAcquisitionPreview; safetySummary: string;
}
export interface ApproveRouteInput { sessionId: string; route: RouteType; actorId: string; approve: boolean; nowMs?: number }

interface Session {
  sessionId: string; preview: SourceAcquisitionPreview; sourceKind: string; sourceRef: string | null;
  expiresAtMs: number; consumed: boolean;
}

const MAX_TEXT = 2_000_000;         // ~2MB pasted text
const MAX_BASE64 = 10_000_000;      // ~10MB encoded xlsx
const MAX_ROWS = 5_000;
const MAX_COLS = 100;
const TTL_MS = 15 * 60 * 1000;

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
function numOrNull(v: unknown): number | null { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function normHeader(h: string): string { return String(h ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
// Classification key: normalized Latin token, or the raw lowercased header for non-Latin (e.g. Arabic) headers so
// supplier templates can still map them explicitly. Record access always uses the RAW header, never this key.
function headerKey(h: string): string { return normHeader(h) || String(h ?? '').trim().toLowerCase(); }

export class MobileKnowledgeSourceAcquisitionService {
  private readonly sessions = new Map<string, Session>();
  private readonly repo: MobileKnowledgeRepository;
  private readonly accessoryImporter: MobileKnowledgeAccessoryFactImporterService;

  constructor(deps?: { db?: SqliteHandle; repo?: MobileKnowledgeRepository; accessoryImporter?: MobileKnowledgeAccessoryFactImporterService }) {
    const dbHandle = (deps?.db ?? (singletonDb as unknown as SqliteHandle));
    this.repo = deps?.repo ?? new MobileKnowledgeRepository(dbHandle);
    this.accessoryImporter = deps?.accessoryImporter ?? new MobileKnowledgeAccessoryFactImporterService(dbHandle);
  }

  private clock(nowMs?: number): number { return typeof nowMs === 'number' ? nowMs : Date.now(); }
  private sweep(now: number): void { for (const [id, s] of this.sessions) if (s.consumed || now > s.expiresAtMs) this.sessions.delete(id); }

  private resolveSourceKind(declared: string | undefined, type: SourceFileType): string {
    const d = String(declared ?? '').trim();
    if (d && TRUST_TO_KIND[d]) {
      if (d === 'imported_user_file') return type === 'json' ? 'imported_json' : type === 'csv' ? 'imported_csv' : 'other';
      return TRUST_TO_KIND[d];
    }
    const RAW = new Set(['manual_seed', 'official', 'gsma', 'mobizil', 'supplier', 'technician', 'imported_csv', 'imported_json', 'saved_html', 'compatibility_studio', 'user_verified', 'other']);
    if (RAW.has(d)) return d;
    return type === 'json' ? 'imported_json' : type === 'csv' ? 'imported_csv' : type === 'saved_html' ? 'saved_html' : type === 'xlsx' ? 'imported_csv' : 'other';
  }

  // verified only for trusted+cleanly-mapped sources; saved_html/user-file/txt default to needs_review.
  private baseStatus(declared: string | undefined, type: SourceFileType, cleanlyMapped: boolean): { status: string; conf: number } {
    const trusted = VERIFIABLE_TRUST.has(String(declared ?? '')) || (type !== 'saved_html' && ['official', 'supplier', 'manual_seed'].includes(this.resolveSourceKind(declared, type)));
    if (trusted && cleanlyMapped) return { status: 'verified', conf: 0.7 };
    return { status: 'needs_review', conf: 0.4 };
  }

  private detectType(input: AnalyzeSourceInput): SourceFileType {
    if (Array.isArray(input.rows)) return 'json';
    const name = String(input.fileName ?? '').toLowerCase();
    const mime = String(input.mimeType ?? '').toLowerCase();
    if (input.base64 || name.endsWith('.xlsx') || mime.includes('spreadsheetml')) return 'xlsx';
    if (name.endsWith('.json') || mime.includes('json')) return 'json';
    if (name.endsWith('.csv') || mime.includes('csv')) return 'csv';
    if (name.endsWith('.html') || name.endsWith('.htm') || mime.includes('html')) return 'saved_html';
    if (name.endsWith('.txt') || mime.includes('plain')) return 'txt';
    const t = String(input.rawText ?? '').trim();
    if (!t) return 'unsupported';
    if (t.startsWith('{') || t.startsWith('[')) return 'json';
    if (/<\s*(html|table|body|div|tr|td)\b/i.test(t)) return 'saved_html';
    if (t.includes(',') || t.includes(';')) return 'csv';
    return 'txt';
  }

  // ---- parsers (in-memory only; no filesystem, no network, no formula/macro execution) ----
  private parseCsv(text: string): { headers: string[]; records: Record<string, string>[] } {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    if (!lines.length) return { headers: [], records: [] };
    const delim = (lines[0].split(';').length > lines[0].split(',').length) ? ';' : ',';
    const splitRow = (line: string): string[] => {
      const out: string[] = []; let cur = ''; let q = false;
      for (let i = 0; i < line.length; i += 1) {
        const c = line[i];
        if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (c === '"') { q = false; } else cur += c; }
        else if (c === '"') q = true; else if (c === delim) { out.push(cur); cur = ''; } else cur += c;
      }
      out.push(cur); return out;
    };
    const headers = splitRow(lines[0]).slice(0, MAX_COLS).map((h) => h.trim());
    const records: Record<string, string>[] = [];
    for (let i = 1; i < lines.length && records.length < MAX_ROWS; i += 1) {
      const cells = splitRow(lines[i]);
      const rec: Record<string, string> = {};
      // Never evaluate a leading formula character; keep the raw value as inert text.
      for (let c = 0; c < headers.length; c += 1) rec[headers[c]] = String(cells[c] ?? '').replace(/^[=+@]/, "'");
      records.push(rec);
    }
    return { headers, records };
  }

  private async parseXlsx(base64: string): Promise<{ headers: string[]; records: Record<string, string>[] }> {
    const ExcelJS = (await import('exceljs')).default as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(base64, 'base64') as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    if (!sheet) return { headers: [], records: [] };
    const cellText = (v: unknown): string => {
      if (v == null) return '';
      if (typeof v === 'object' && v !== null && 'result' in (v as Record<string, unknown>)) return String((v as { result?: unknown }).result ?? '');
      if (typeof v === 'object' && v !== null && 'text' in (v as Record<string, unknown>)) return String((v as { text?: unknown }).text ?? '');
      return String(v);
    };
    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, col) => { if (col <= MAX_COLS) headers[col - 1] = cellText(cell.value).trim(); });
    const records: Record<string, string>[] = [];
    for (let r = 2; r <= sheet.rowCount && records.length < MAX_ROWS; r += 1) {
      const row = sheet.getRow(r); const rec: Record<string, string> = {}; let any = false;
      for (let c = 0; c < headers.length; c += 1) { const val = cellText(row.getCell(c + 1).value).replace(/^[=+@]/, "'"); rec[headers[c]] = val; if (val) any = true; }
      if (any) records.push(rec);
    }
    return { headers, records };
  }

  private parseJsonRows(input: AnalyzeSourceInput): { headers: string[]; records: Record<string, string>[] } {
    let data: unknown = input.rows;
    if (data == null && input.rawText) data = JSON.parse(input.rawText);
    let arr: unknown[] = [];
    if (Array.isArray(data)) arr = data;
    else if (data && typeof data === 'object') {
      const o = data as Record<string, unknown>;
      arr = Array.isArray(o.rows) ? o.rows : Array.isArray(o.profiles) ? o.profiles : Array.isArray(o.items) ? o.items : [data];
    }
    const headerSet = new Set<string>();
    const records: Record<string, string>[] = [];
    for (const row of arr.slice(0, MAX_ROWS)) {
      if (!row || typeof row !== 'object') continue;
      const rec: Record<string, string> = {};
      for (const [k, v] of Object.entries(row as Record<string, unknown>)) { headerSet.add(k); rec[k] = v == null ? '' : String(typeof v === 'object' ? JSON.stringify(v) : v); }
      records.push(rec);
    }
    return { headers: [...headerSet].slice(0, MAX_COLS), records };
  }

  // Saved HTML: text-only. Strip script/style blocks and all tags; extract table rows if present. No assets, no images, no network.
  private parseHtml(text: string): { headers: string[]; records: Record<string, string>[]; plainText: string } {
    const noScript = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const tableMatch = noScript.match(/<table[\s\S]*?<\/table>/i);
    let headers: string[] = []; const records: Record<string, string>[] = [];
    if (tableMatch) {
      const rows = [...tableMatch[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0]);
      const cellsOf = (tr: string): string[] => [...tr.matchAll(/<t[dh][\s\S]*?<\/t[dh]>/gi)].map((c) => c[0].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
      if (rows.length) { headers = cellsOf(rows[0]).slice(0, MAX_COLS); }
      for (let i = 1; i < rows.length && records.length < MAX_ROWS; i += 1) {
        const cells = cellsOf(rows[i]); const rec: Record<string, string> = {};
        for (let c = 0; c < headers.length; c += 1) rec[headers[c]] = cells[c] ?? '';
        records.push(rec);
      }
    }
    const plainText = noScript.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4000);
    return { headers, records, plainText };
  }

  // ---- column classification + candidate mapping ----
  private classifyColumns(headers: string[], override?: Map<string, string>): { roles: Map<string, string>; unknown: string[]; outOfScope: string[] } {
    const roles = new Map<string, string>(); const unknown: string[] = []; const outOfScope: string[] = [];
    for (const raw of headers) {
      const h = headerKey(raw);
      if (!h) continue;
      const ov = override?.get(h);
      if (ov) {
        if (ov === '__ignored__') continue;
        if (ov === '__out_of_scope__') { outOfScope.push(raw); continue; }
        if (ov === '__needs_review__') { unknown.push(raw); continue; }
        roles.set(raw, ov); continue;
      }
      if (OUT_OF_SCOPE_COLUMN.test(h) && !SKU_COLS.has(h)) { outOfScope.push(raw); continue; }
      if (SKU_COLS.has(h)) { roles.set(raw, 'sku'); continue; }
      if (DEVICE_BRAND_COLS.has(h)) roles.set(raw, 'brand');
      else if (DEVICE_MODEL_COLS.has(h)) roles.set(raw, 'model');
      else if (ACCESSORY_TYPE_COLS.has(h)) roles.set(raw, 'accessory_type');
      else if (CONNECTOR_COLS.has(h)) roles.set(raw, 'connector');
      else if (WATTAGE_COLS.has(h)) roles.set(raw, 'wattage');
      else if (STANDARD_COLS.has(h)) roles.set(raw, 'standard');
      else if (CASE_FAMILY_COLS.has(h)) roles.set(raw, 'case_family');
      else if (SCREEN_FAMILY_COLS.has(h)) roles.set(raw, 'screen_family');
      else if (LENS_FAMILY_COLS.has(h)) roles.set(raw, 'lens_family');
      else if (REPAIR_FAMILY_COLS.has(h)) roles.set(raw, 'repair_family');
      else if (NOTES_COLS.has(h)) roles.set(raw, 'notes');
      else unknown.push(raw);
    }
    return { roles, unknown, outOfScope };
  }

  private resolveProfile(brand: string | null, model: string | null): string | null {
    return this.resolveProfileDetailed(brand, model).profileId;
  }

  // READ-ONLY device resolution with a diagnostic reason (MKI-14C). reason is 'ok' only when a profile resolves.
  private resolveProfileDetailed(brand: string | null, model: string | null): { profileId: string | null; reason: RowRejectionCode } {
    if (!brand || !model) return { profileId: null, reason: 'invalid_required_field' };
    const brandId = this.repo.findBrandIdByNormalized(normalizeName(brand));
    if (!brandId) return { profileId: null, reason: 'brand_not_found' };
    const normModel = normalizeName(model);
    if (this.repo.countModelsByBrandNormalized(brandId, normModel) > 1) return { profileId: null, reason: 'ambiguous_model' };
    const modelId = this.repo.findModelIdByBrandNormalized(brandId, normModel);
    if (!modelId) return { profileId: null, reason: 'model_not_found' };
    const profileId = this.repo.findProfileIdByModel(modelId);
    if (!profileId) return { profileId: null, reason: 'model_not_found' };
    return { profileId, reason: 'ok' };
  }

  private byRole(rec: Record<string, string>, roles: Map<string, string>, role: string): string | null {
    for (const [col, r] of roles) if (r === role) { const v = str(rec[col]); if (v) return v; }
    return null;
  }

  analyzeSource(input: AnalyzeSourceInput): AnalyzeSourceResult {
    const now = this.clock(input.nowMs);
    this.sweep(now);
    if ((input.rawText && input.rawText.length > MAX_TEXT)) throw new Error('source payload exceeds max text size');
    if ((input.base64 && input.base64.length > MAX_BASE64)) throw new Error('source payload exceeds max binary size');

    const type = this.detectType(input);
    const safetyWarnings: string[] = [
      'This preview does not create products, stock, price, sales, purchases or messages.',
      'Compatibility candidates are NOT governed approvals — Compatibility Studio remains the authority.',
    ];
    if (type === 'unsupported') throw new Error('unsupported source type (supported: csv, json, xlsx, saved_html, txt)');

    // XLSX must be analyzed via analyzeSourceAsync (needs async workbook load).
    if (type === 'xlsx') throw new Error('xlsx analysis requires analyzeSourceAsync');

    let parsed: { headers: string[]; records: Record<string, string>[]; plainText?: string };
    if (type === 'json') parsed = this.parseJsonRows(input);
    else if (type === 'csv') parsed = this.parseCsv(String(input.rawText ?? ''));
    else if (type === 'saved_html') parsed = this.parseHtml(String(input.rawText ?? ''));
    else parsed = this.parseTxt(String(input.rawText ?? ''));
    return this.buildResult(input, type, parsed, now, safetyWarnings);
  }

  async analyzeSourceAsync(input: AnalyzeSourceInput): Promise<AnalyzeSourceResult> {
    const type = this.detectType(input);
    if (type !== 'xlsx') return this.analyzeSource(input);
    const now = this.clock(input.nowMs);
    this.sweep(now);
    if (input.base64 && input.base64.length > MAX_BASE64) throw new Error('source payload exceeds max binary size');
    const parsed = await this.parseXlsx(String(input.base64 ?? ''));
    return this.buildResult(input, 'xlsx', parsed, now, [
      'This preview does not create products, stock, price, sales, purchases or messages.',
      'Compatibility candidates are NOT governed approvals — Compatibility Studio remains the authority.',
    ]);
  }

  private parseTxt(text: string): { headers: string[]; records: Record<string, string>[]; plainText: string } {
    // Technician / manual notes: line-oriented "key: value" recognition; otherwise a single notes candidate.
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_ROWS);
    const rec: Record<string, string> = {};
    for (const l of lines) { const m = l.match(/^([a-z0-9 _-]{2,40}):\s*(.+)$/i); if (m) rec[normHeader(m[1])] = m[2].trim(); }
    const headers = Object.keys(rec);
    return { headers, records: headers.length ? [rec] : [], plainText: text.slice(0, 4000) };
  }

  private buildResult(input: AnalyzeSourceInput, type: SourceFileType, parsed: { headers: string[]; records: Record<string, string>[]; plainText?: string }, now: number, safetyWarnings: string[]): AnalyzeSourceResult {
    const sourceKind = this.resolveSourceKind(input.sourceKind, type);
    const sourceRef = str(input.sourceRef) ?? (str(input.fileName) ? `file:${str(input.fileName)}` : null);
    let override: Map<string, string> | undefined;
    if (input.columnMapping && typeof input.columnMapping === 'object') {
      override = new Map();
      for (const [supplierHeader, canonical] of Object.entries(input.columnMapping)) {
        const role = CANONICAL_TO_ROLE[String(canonical)];
        if (role) override.set(headerKey(supplierHeader), role);
      }
    }
    const { roles, unknown, outOfScope } = this.classifyColumns(parsed.headers, override);
    if (outOfScope.length) safetyWarnings.push(`Out-of-scope columns ignored (money/stock/POS): ${outOfScope.join(', ')}`);

    const accessoryRequirementCandidates: AccessoryRequirementCandidate[] = [];
    const compatibilityFactCandidates: CompatibilityFactCandidate[] = [];
    const deviceProfileCandidates: SimpleCandidate[] = [];
    const boxContentCandidates: SimpleCandidate[] = [];
    const fitmentDimensionCandidates: SimpleCandidate[] = [];
    const conflicts: string[] = [];
    const seenDevices = new Set<string>();
    const rowDiagnostics: RowDiagnostic[] = [];

    for (let rowI = 0; rowI < parsed.records.length; rowI += 1) {
      const rec = parsed.records[rowI];
      const rowIndex = rowI + 1;
      const brand = this.byRole(rec, roles, 'brand');
      const model = this.byRole(rec, roles, 'model');
      const deviceLabel = [brand, model].filter(Boolean).join(' ') || '(unspecified device)';
      const resolution = this.resolveProfileDetailed(brand, model);
      const profileId = resolution.profileId;
      const sku = this.byRole(rec, roles, 'sku');
      // supplier SKU is an EXTERNAL reference only — never a product id.
      const skuNote = sku ? `supplier_sku:${sku}` : null;
      const rowRef = [sourceRef, skuNote].filter(Boolean).join(' | ') || sourceRef;

      if (brand && model && !seenDevices.has(deviceLabel)) {
        seenDevices.add(deviceLabel);
        deviceProfileCandidates.push({ deviceLabel, detail: profileId ? `resolved profileId=${profileId}` : 'no matching device profile in knowledge base', knowledgeStatus: profileId ? 'needs_review' : 'unknown', mappingReason: profileId ? 'brand+model resolved read-only to an existing profile' : 'device not found — mobile profile import required first' });
      }

      const accessoryTypeRaw = (this.byRole(rec, roles, 'accessory_type') ?? '').toLowerCase().replace(/[^a-z_]/g, '_');
      const accessoryTypeUnsupported = accessoryTypeRaw !== '' && !ACCESSORY_TYPES.has(accessoryTypeRaw) && !REPAIRish.has(accessoryTypeRaw);
      const accessoryType = ACCESSORY_TYPES.has(accessoryTypeRaw) ? accessoryTypeRaw : (REPAIRish.has(accessoryTypeRaw) ? accessoryTypeRaw : (accessoryTypeRaw ? 'other' : ''));
      const isRepair = REPAIRish.has(accessoryType);
      const producedRequirementKeys: string[] = [];
      const producedRequirements: Array<{ requirementKey: string; requirementValue: string }> = [];

      const pushReq = (requirementKey: string, requirementValue: string, matchRule: string, numericValue: number | null, cleanly: boolean) => {
        if (!accessoryType || !requirementValue) return;
        const base = this.baseStatus(input.sourceKind, type, cleanly && !!profileId);
        const status = isRepair ? 'needs_review' : (profileId ? base.status : 'needs_review');
        producedRequirementKeys.push(requirementKey);
        producedRequirements.push({ requirementKey, requirementValue });
        accessoryRequirementCandidates.push({
          mobileDeviceProfileId: profileId, deviceLabel, accessoryType, requirementKey, requirementValue,
          numericValue, matchRule, knowledgeStatus: status, confidenceScore: status === 'verified' ? base.conf : 0.4,
          sourceKind, sourceRef: rowRef, notes: [this.byRole(rec, roles, 'notes'), skuNote].filter(Boolean).join(' | ') || null,
          mappingReason: profileId ? `mapped ${accessoryType}.${requirementKey}=${requirementValue}` : 'device unresolved — requirement stored as needs_review',
          rowIndex, supplierSku: sku, brand, model,
        });
      };

      const connector = this.byRole(rec, roles, 'connector');
      if (connector) { const canon = CONNECTOR_CANON[connector.toLowerCase()] ?? connector.toLowerCase(); pushReq('connector_type', canon, 'exact', null, !!CONNECTOR_CANON[connector.toLowerCase()]); }
      const wattage = numOrNull(this.byRole(rec, roles, 'wattage'));
      if (wattage != null) pushReq('min_wattage', String(wattage), 'numeric_gte', wattage, true);
      const standard = this.byRole(rec, roles, 'standard');
      if (standard) pushReq('charging_standard', standard, 'standard_compatible', null, true);
      const caseFam = this.byRole(rec, roles, 'case_family');
      if (caseFam) pushReq('case_fit_family', caseFam, 'same_family', null, true);
      const screenFam = this.byRole(rec, roles, 'screen_family');
      if (screenFam) pushReq('screen_fit_family', screenFam, 'same_family', null, true);
      const lensFam = this.byRole(rec, roles, 'lens_family');
      if (lensFam) pushReq('lens_fit_family', lensFam, 'same_family', null, true);
      const repairFam = this.byRole(rec, roles, 'repair_family');
      if (repairFam) pushReq('repair_part_family', repairFam, 'same_family', null, false);

      // Notes that state cross-device fit become a compatibility CANDIDATE (never governed), needs_review.
      const notes = this.byRole(rec, roles, 'notes');
      if (notes && /\b(fit|fits|compatible|works with)\b/i.test(notes)) {
        const factType = accessoryType === 'case' || accessoryType === 'back_cover' ? 'case_fit' : accessoryType === 'screen_protector' ? 'screen_fit' : 'shared_family';
        compatibilityFactCandidates.push({
          mobileDeviceProfileId: profileId, deviceLabel, factType, factKey: `${accessoryType || 'accessory'}_fit_note`,
          factValue: notes.slice(0, 120), compatibilityScope: 'candidate_only', knowledgeStatus: 'needs_review',
          confidenceScore: 0.3, sourceKind, sourceRef: rowRef, mappingReason: 'supplier note claims cross-device fit — candidate only, needs Compatibility Studio review',
        });
      }

      // MKI-14C: per-row rejection diagnostic. 'ok' only when the row produced at least one resolved requirement.
      const resolvedProduced = !!profileId && producedRequirementKeys.length > 0;
      let rejectionCode: RowRejectionCode = 'ok';
      if (!resolvedProduced) {
        if (resolution.reason !== 'ok') rejectionCode = resolution.reason;
        else if (accessoryTypeUnsupported) rejectionCode = 'unsupported_accessory_type';
        else rejectionCode = 'invalid_required_field';
      }
      rowDiagnostics.push({ rowIndex, supplierSku: sku, brand, model, accessoryTypeRaw: accessoryTypeRaw || null, accessoryType, accessoryTypeUnsupported, resolvedProfileId: profileId, rejectionCode, producedRequirementKeys, producedRequirements });
    }

    const proposedRoutes: RouteType[] = [];
    if (accessoryRequirementCandidates.some((c) => c.mobileDeviceProfileId)) proposedRoutes.push('accessory_facts');
    if (compatibilityFactCandidates.length) proposedRoutes.push('compatibility_studio_review');
    if (deviceProfileCandidates.some((c) => c.knowledgeStatus === 'unknown')) proposedRoutes.push('needs_review_only');
    if (!proposedRoutes.length) proposedRoutes.push('needs_review_only');

    const preview: SourceAcquisitionPreview = {
      detectedType: type, detectedColumns: parsed.headers, rowCount: parsed.records.length,
      deviceProfileCandidates, accessoryRequirementCandidates, boxContentCandidates, fitmentDimensionCandidates,
      compatibilityFactCandidates, unknownColumns: unknown, outOfScopeColumns: outOfScope, conflicts, safetyWarnings, proposedRoutes, rowDiagnostics,
    };

    const sessionId = crypto.randomUUID();
    const expiresAtMs = now + TTL_MS;
    this.sessions.set(sessionId, { sessionId, preview, sourceKind, sourceRef, expiresAtMs, consumed: false });
    return { ok: true, sessionId, expiresAt: new Date(expiresAtMs).toISOString(), preview, safetySummary: 'read-only analyze; writes nothing; approve routes only through domain importers; no products/stock/price/POS/messaging' };
  }

  getSourceAcquisitionSession(sessionId: string): { exists: boolean; preview?: SourceAcquisitionPreview; proposedRoutes?: RouteType[] } {
    const s = this.sessions.get(sessionId);
    return s ? { exists: true, preview: s.preview, proposedRoutes: s.preview.proposedRoutes } : { exists: false };
  }

  rejectSourceAcquisitionSession(input: { sessionId: string }): { rejected: boolean } {
    return { rejected: this.sessions.delete(String(input?.sessionId ?? '')) };
  }

  // The ONLY method that can trigger persistence — and only by delegating to the approve-gated MKI-9D importer.
  approveSourceAcquisitionRoute(input: ApproveRouteInput): {
    ok: true; route: RouteType; persisted: boolean; result: Record<string, unknown>; message: string;
  } {
    if (input?.approve !== true) throw new Error('approveSourceAcquisitionRoute requires approve===true');
    const actorId = String(input?.actorId ?? '').trim();
    if (!actorId) throw new Error('approveSourceAcquisitionRoute requires actorId');
    const now = this.clock(input.nowMs);
    const session = this.sessions.get(String(input?.sessionId ?? ''));
    if (!session) throw new Error('unknown_or_expired_session');
    if (session.consumed) throw new Error('session_consumed');
    if (now > session.expiresAtMs) { this.sessions.delete(session.sessionId); throw new Error('unknown_or_expired_session'); }
    const route = input.route;

    if (route === 'reject') { session.consumed = true; this.sessions.delete(session.sessionId); return { ok: true, route, persisted: false, result: {}, message: 'session rejected; nothing written' }; }
    if (route === 'needs_review_only') { session.consumed = true; return { ok: true, route, persisted: false, result: {}, message: 'candidates marked needs_review; nothing written' }; }
    if (route === 'mobile_profile_facts') {
      return { ok: true, route, persisted: false, result: {}, message: 'mobile profile facts must be reviewed and imported via the Mobile Knowledge device importer; not auto-persisted here' };
    }
    if (route === 'compatibility_studio_review') {
      // Produce a review payload ONLY. No writes to governed tables. Compatibility Studio remains authoritative.
      const reviewItems = session.preview.compatibilityFactCandidates.map((c) => ({ deviceLabel: c.deviceLabel, factType: c.factType, factValue: c.factValue, scope: c.compatibilityScope, status: c.knowledgeStatus }));
      return { ok: true, route, persisted: false, result: { reviewItems, count: reviewItems.length }, message: 'compatibility candidates prepared for Compatibility Studio review; no governed compatibility written' };
    }

    // route === 'accessory_facts' — build MKI-9D input from resolved candidates and persist via the importer.
    const byProfile = new Map<string, { mobileDeviceProfileId: string; accessoryRequirements: unknown[]; compatibilityFacts: unknown[] }>();
    for (const c of session.preview.accessoryRequirementCandidates) {
      if (!c.mobileDeviceProfileId) continue;
      const bucket = byProfile.get(c.mobileDeviceProfileId) ?? { mobileDeviceProfileId: c.mobileDeviceProfileId, accessoryRequirements: [], compatibilityFacts: [] };
      bucket.accessoryRequirements.push({
        accessoryType: c.accessoryType, requirementKey: c.requirementKey, requirementValue: c.requirementValue,
        numericValue: c.numericValue, matchRule: c.matchRule, isRequired: true, knowledgeStatus: c.knowledgeStatus,
        confidenceScore: c.confidenceScore, sourceKind: c.sourceKind, sourceRef: c.sourceRef, notes: c.notes,
      });
      byProfile.set(c.mobileDeviceProfileId, bucket);
    }
    for (const c of session.preview.compatibilityFactCandidates) {
      if (!c.mobileDeviceProfileId) continue;
      const bucket = byProfile.get(c.mobileDeviceProfileId) ?? { mobileDeviceProfileId: c.mobileDeviceProfileId, accessoryRequirements: [], compatibilityFacts: [] };
      bucket.compatibilityFacts.push({
        factType: c.factType, factKey: c.factKey, factValue: c.factValue, compatibilityScope: c.compatibilityScope,
        knowledgeStatus: c.knowledgeStatus, confidenceScore: c.confidenceScore, sourceKind: c.sourceKind, sourceRef: c.sourceRef,
      });
      byProfile.set(c.mobileDeviceProfileId, bucket);
    }
    const profiles = [...byProfile.values()];
    if (!profiles.length) { session.consumed = true; return { ok: true, route, persisted: false, result: {}, message: 'no resolved-profile accessory facts to route; nothing written' }; }

    const analyzed = this.accessoryImporter.analyzeAccessoryFactImportSession({ sourceKind: session.sourceKind, sourceRef: session.sourceRef ?? undefined, actorId, profiles, nowMs: now });
    const approved = this.accessoryImporter.approveAccessoryFactImportSession({ sessionId: analyzed.sessionId, actorId, approve: true, nowMs: now });
    session.consumed = true;
    this.sessions.delete(session.sessionId);
    return { ok: true, route, persisted: true, result: { analyze: { proposedWrites: analyzed.proposedWrites, errors: analyzed.errors }, approve: approved }, message: `routed ${profiles.length} profile(s) to the MKI-9D accessory fact importer` };
  }
}
