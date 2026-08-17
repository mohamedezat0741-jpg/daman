// Mobile Knowledge — Supplier Onboarding & Field Mapping Wizard (Phase MKI-11A). Backend service only.
//
// Persists supplier source PROFILES and reusable field-MAPPING TEMPLATES (tables from migration 123), and drives
// template-based analysis. It writes ONLY the three MKI-11A onboarding tables. Actual fact persistence flows through
// the MKI-10B Source Acquisition service, which routes ONLY to the approve-gated MKI-9D importer. This service
// NEVER writes products/stock/price/POS/sales/purchases/cashbox/ledger/customer balances, NEVER approves governed
// compatibility or writes Compatibility Studio tables, NEVER sends WhatsApp/campaign/Telegram, does NO network,
// scraping or image download. Mapping templates may NOT map any column to a business target (product_id/price/
// stock/...); such columns can only be marked out_of_scope / ignored / needs_review. supplier_sku is an external
// reference only — never a product id.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeSourceAcquisitionService, type RouteType } from './mobile-knowledge-source-acquisition.service.js';
import { scoreSupplierPreview, type SupplierQualityMetrics } from './mobile-knowledge-supplier-quality.service.js';

const SUPPLIER_SOURCE_KIND = new Set(['official', 'supplier', 'technician', 'imported_csv', 'imported_json', 'saved_html', 'user_verified', 'other']);
const TEMPLATE_SOURCE_TYPE = new Set(['csv', 'json', 'xlsx', 'txt', 'saved_html']);
const TEMPLATE_ROUTE_TYPE = new Set(['accessory_facts', 'mobile_profile_facts', 'compatibility_studio_review', 'needs_review_only']);

// Canonical SAFE mapping targets. A template may only map a supplier column to one of these. Business/money/stock/
// POS targets are intentionally ABSENT — such columns must be marked out_of_scope / ignored / needs_review.
const ALLOWED_TARGETS = new Set([
  'brand', 'model', 'variant', 'release_year', 'notes',
  'compatible_brand', 'compatible_model', 'accessory_type', 'connector', 'cable_type', 'wattage', 'standard',
  'case_family', 'screen_family', 'lens_family', 'repair_part_family', 'part_family', 'part_type',
  'box_content', 'requirement_type', 'requirement_key', 'requirement_value', 'fitment_type', 'fitment_key',
  'fitment_value', 'compatibility_fact_key', 'compatibility_fact_value', 'knowledge_status', 'source_ref',
  'supplier_sku_external', 'ignored', 'out_of_scope', 'needs_review',
]);
// Business targets that must NEVER be a mapping destination (defense-in-depth; they are also simply not allowed).
const FORBIDDEN_TARGET = /product_?id|price|cost|stock|qty|quantity|inventory|invoice|payment|cashbox|ledger|balance|whatsapp|campaign|telegram/i;

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }

export interface SupplierInput { id?: string; supplierName?: string; supplierCode?: string; sourceKind?: string; defaultLocale?: string; notes?: string; isActive?: boolean; actorId?: string; nowMs?: number }
export interface TemplateInput { id?: string; supplierId?: string; templateName?: string; sourceType?: string; routeType?: string; mapping?: Record<string, string>; safetyRules?: unknown; sampleHeaders?: unknown; actorId?: string; nowMs?: number }
export interface AnalyzeWithTemplateInput { templateId: string; rawText?: string; base64?: string; rows?: unknown[]; fileName?: string; sourceRef?: string; nowMs?: number }
export interface ApproveWithTemplateInput { templateId: string; sessionId: string; route: RouteType; actorId: string; approve: boolean; nowMs?: number }

type Row = Record<string, unknown>;

export class MobileKnowledgeSupplierOnboardingService {
  private readonly db: SqliteHandle;
  private readonly sourceAcquisition: MobileKnowledgeSourceAcquisitionService;

  constructor(deps?: { db?: SqliteHandle; sourceAcquisition?: MobileKnowledgeSourceAcquisitionService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.sourceAcquisition = deps?.sourceAcquisition ?? new MobileKnowledgeSourceAcquisitionService({ db: this.db });
  }

  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }
  private audit(templateId: string | null, action: string, actorId: string | null, details: unknown, ts: string): void {
    this.db.prepare(`INSERT INTO mobile_knowledge_source_template_audit (id, template_id, action, actor_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(crypto.randomUUID(), templateId, action, actorId, details != null ? JSON.stringify(details) : null, ts);
  }

  // ---- supplier profiles ----
  createSupplierProfile(input: SupplierInput): { ok: true; id: string } {
    const name = str(input.supplierName);
    if (!name) throw new Error('supplierName is required');
    const sourceKind = String(input.sourceKind ?? '');
    if (!SUPPLIER_SOURCE_KIND.has(sourceKind)) throw new Error(`invalid sourceKind: ${sourceKind}`);
    const ts = this.now(input.nowMs);
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, supplier_code, source_kind, default_locale, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .run(id, name, str(input.supplierCode), sourceKind, str(input.defaultLocale), str(input.notes), ts, ts);
    return { ok: true, id };
  }

  updateSupplierProfile(input: SupplierInput): { ok: true; updated: boolean } {
    const id = str(input.id);
    if (!id) throw new Error('supplier id is required');
    if (input.sourceKind != null && !SUPPLIER_SOURCE_KIND.has(String(input.sourceKind))) throw new Error(`invalid sourceKind: ${input.sourceKind}`);
    const ts = this.now(input.nowMs);
    const res = this.db.prepare(`UPDATE mobile_knowledge_source_suppliers SET supplier_name = COALESCE(?, supplier_name), supplier_code = COALESCE(?, supplier_code), source_kind = COALESCE(?, source_kind), default_locale = COALESCE(?, default_locale), notes = COALESCE(?, notes), is_active = COALESCE(?, is_active), updated_at = ? WHERE id = ?`)
      .run(str(input.supplierName), str(input.supplierCode), input.sourceKind != null ? String(input.sourceKind) : null, str(input.defaultLocale), str(input.notes), input.isActive == null ? null : (input.isActive ? 1 : 0), ts, id) as { changes?: number };
    return { ok: true, updated: Number(res?.changes ?? 0) > 0 };
  }

  listSupplierProfiles(input?: { includeInactive?: boolean }): { ok: true; suppliers: Row[] } {
    const where = input?.includeInactive ? '' : 'WHERE is_active = 1';
    const rows = this.db.prepare(`SELECT id, supplier_name AS supplierName, supplier_code AS supplierCode, source_kind AS sourceKind, default_locale AS defaultLocale, notes, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM mobile_knowledge_source_suppliers ${where} ORDER BY supplier_name`).all() as Row[];
    return { ok: true, suppliers: rows };
  }

  getSupplierProfile(id: string): { ok: true; supplier: Row | null } {
    const row = this.db.prepare(`SELECT id, supplier_name AS supplierName, supplier_code AS supplierCode, source_kind AS sourceKind, default_locale AS defaultLocale, notes, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM mobile_knowledge_source_suppliers WHERE id = ? LIMIT 1`).get(String(id ?? '')) as Row | undefined;
    return { ok: true, supplier: row ?? null };
  }

  // ---- mapping templates ----
  private validateMapping(mapping: Record<string, string> | undefined): Record<string, string> {
    if (!mapping || typeof mapping !== 'object') throw new Error('mapping is required');
    const clean: Record<string, string> = {};
    for (const [header, target] of Object.entries(mapping)) {
      const t = String(target);
      if (FORBIDDEN_TARGET.test(t)) throw new Error(`forbidden mapping target '${t}' for column '${header}' — business fields may only be out_of_scope/ignored`);
      if (!ALLOWED_TARGETS.has(t)) throw new Error(`unknown mapping target '${t}' for column '${header}'`);
      clean[header] = t;
    }
    return clean;
  }

  createMappingTemplate(input: TemplateInput): { ok: true; id: string } {
    const name = str(input.templateName);
    if (!name) throw new Error('templateName is required');
    const sourceType = String(input.sourceType ?? '');
    if (!TEMPLATE_SOURCE_TYPE.has(sourceType)) throw new Error(`invalid sourceType: ${sourceType}`);
    const routeType = String(input.routeType ?? '');
    if (!TEMPLATE_ROUTE_TYPE.has(routeType)) throw new Error(`invalid routeType: ${routeType}`);
    const mapping = this.validateMapping(input.mapping);
    const ts = this.now(input.nowMs);
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO mobile_knowledge_source_mapping_templates (id, supplier_id, template_name, source_type, route_type, mapping_json, safety_rules_json, sample_headers_json, is_active, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`)
      .run(id, str(input.supplierId), name, sourceType, routeType, JSON.stringify(mapping), input.safetyRules != null ? JSON.stringify(input.safetyRules) : null, input.sampleHeaders != null ? JSON.stringify(input.sampleHeaders) : null, str(input.actorId), str(input.actorId), ts, ts);
    this.audit(id, 'created', str(input.actorId), { templateName: name, routeType, sourceType }, ts);
    return { ok: true, id };
  }

  updateMappingTemplate(input: TemplateInput): { ok: true; updated: boolean } {
    const id = str(input.id);
    if (!id) throw new Error('template id is required');
    if (input.sourceType != null && !TEMPLATE_SOURCE_TYPE.has(String(input.sourceType))) throw new Error(`invalid sourceType: ${input.sourceType}`);
    if (input.routeType != null && !TEMPLATE_ROUTE_TYPE.has(String(input.routeType))) throw new Error(`invalid routeType: ${input.routeType}`);
    const mappingJson = input.mapping != null ? JSON.stringify(this.validateMapping(input.mapping)) : null;
    const ts = this.now(input.nowMs);
    const res = this.db.prepare(`UPDATE mobile_knowledge_source_mapping_templates SET template_name = COALESCE(?, template_name), source_type = COALESCE(?, source_type), route_type = COALESCE(?, route_type), mapping_json = COALESCE(?, mapping_json), safety_rules_json = COALESCE(?, safety_rules_json), sample_headers_json = COALESCE(?, sample_headers_json), updated_by = COALESCE(?, updated_by), updated_at = ? WHERE id = ?`)
      .run(str(input.templateName), input.sourceType != null ? String(input.sourceType) : null, input.routeType != null ? String(input.routeType) : null, mappingJson, input.safetyRules != null ? JSON.stringify(input.safetyRules) : null, input.sampleHeaders != null ? JSON.stringify(input.sampleHeaders) : null, str(input.actorId), ts, id) as { changes?: number };
    const updated = Number(res?.changes ?? 0) > 0;
    if (updated) this.audit(id, 'updated', str(input.actorId), { fields: Object.keys(input) }, ts);
    return { ok: true, updated };
  }

  deactivateMappingTemplate(input: { id: string; actorId?: string; nowMs?: number }): { ok: true; deactivated: boolean } {
    const id = str(input.id);
    if (!id) throw new Error('template id is required');
    const ts = this.now(input.nowMs);
    const res = this.db.prepare(`UPDATE mobile_knowledge_source_mapping_templates SET is_active = 0, updated_at = ? WHERE id = ?`).run(ts, id) as { changes?: number };
    const deactivated = Number(res?.changes ?? 0) > 0;
    if (deactivated) this.audit(id, 'deactivated', str(input.actorId), null, ts);
    return { ok: true, deactivated };
  }

  listMappingTemplates(input?: { supplierId?: string; includeInactive?: boolean }): { ok: true; templates: Row[] } {
    const clauses: string[] = []; const params: unknown[] = [];
    if (!input?.includeInactive) clauses.push('is_active = 1');
    if (input?.supplierId) { clauses.push('supplier_id = ?'); params.push(String(input.supplierId)); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(`SELECT id, supplier_id AS supplierId, template_name AS templateName, source_type AS sourceType, route_type AS routeType, mapping_json AS mappingJson, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM mobile_knowledge_source_mapping_templates ${where} ORDER BY template_name`).all(...params) as Row[];
    return { ok: true, templates: rows };
  }

  getMappingTemplate(id: string): { ok: true; template: Row | null } {
    const row = this.db.prepare(`SELECT id, supplier_id AS supplierId, template_name AS templateName, source_type AS sourceType, route_type AS routeType, mapping_json AS mappingJson, safety_rules_json AS safetyRulesJson, sample_headers_json AS sampleHeadersJson, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM mobile_knowledge_source_mapping_templates WHERE id = ? LIMIT 1`).get(String(id ?? '')) as Row | undefined;
    return { ok: true, template: row ?? null };
  }

  private loadActiveTemplate(templateId: string): { mapping: Record<string, string>; sourceType: string; routeType: RouteType; supplierId: string | null } {
    const row = this.db.prepare(`SELECT supplier_id AS supplierId, source_type AS sourceType, route_type AS routeType, mapping_json AS mappingJson, is_active AS isActive FROM mobile_knowledge_source_mapping_templates WHERE id = ? LIMIT 1`).get(String(templateId ?? '')) as Row | undefined;
    if (!row) throw new Error('template not found');
    if (Number(row.isActive) !== 1) throw new Error('template is inactive');
    let mapping: Record<string, string> = {};
    try { mapping = JSON.parse(String(row.mappingJson ?? '{}')); } catch { mapping = {}; }
    return { mapping, sourceType: String(row.sourceType), routeType: String(row.routeType) as RouteType, supplierId: row.supplierId == null ? null : String(row.supplierId) };
  }

  private supplierSourceKind(supplierId: string | null): string | undefined {
    if (!supplierId) return undefined;
    const row = this.db.prepare(`SELECT source_kind AS sourceKind FROM mobile_knowledge_source_suppliers WHERE id = ? LIMIT 1`).get(supplierId) as Row | undefined;
    return row ? String(row.sourceKind) : undefined;
  }

  // READ-ONLY: parse + map + preview via the MKI-10B Source Acquisition service. Writes nothing.
  async analyzeWithTemplate(input: AnalyzeWithTemplateInput): Promise<{ ok: true; sessionId: string; templateId: string; routeType: RouteType; typeMismatch: boolean; preview: unknown; safetySummary: string }> {
    const tpl = this.loadActiveTemplate(String(input?.templateId ?? ''));
    const sourceKind = this.supplierSourceKind(tpl.supplierId) ?? 'imported_user_file';
    const analyzed = await this.sourceAcquisition.analyzeSourceAsync({
      sourceKind, fileName: str(input.fileName) ?? undefined, sourceRef: str(input.sourceRef) ?? undefined,
      rawText: input.rawText, base64: input.base64, rows: input.rows, columnMapping: tpl.mapping, nowMs: input.nowMs,
    });
    const typeMismatch = String((analyzed.preview as { detectedType?: string }).detectedType) !== tpl.sourceType;
    return { ok: true, sessionId: analyzed.sessionId, templateId: String(input.templateId), routeType: tpl.routeType, typeMismatch, preview: analyzed.preview, safetySummary: analyzed.safetySummary };
  }

  // READ-ONLY: analyze with template + compute data-quality metrics. Writes nothing.
  async analyzeWithTemplateQuality(input: AnalyzeWithTemplateInput): Promise<{ ok: true; sessionId: string; templateId: string; routeType: RouteType; typeMismatch: boolean; preview: unknown; quality: SupplierQualityMetrics }> {
    const analyzed = await this.analyzeWithTemplate(input);
    const quality = scoreSupplierPreview(analyzed.preview as Parameters<typeof scoreSupplierPreview>[0]);
    return { ok: true, sessionId: analyzed.sessionId, templateId: analyzed.templateId, routeType: analyzed.routeType, typeMismatch: analyzed.typeMismatch, preview: analyzed.preview, quality };
  }

  // Persists ONLY via the MKI-10B approve path (which routes accessory_facts to the MKI-9D importer). approve:true + actorId required.
  approveWithTemplateRoute(input: ApproveWithTemplateInput): { ok: true; route: RouteType; persisted: boolean; result: Record<string, unknown>; message: string } {
    if (input?.approve !== true) throw new Error('approveWithTemplateRoute requires approve===true');
    const actorId = String(input?.actorId ?? '').trim();
    if (!actorId) throw new Error('approveWithTemplateRoute requires actorId');
    const templateId = str(input.templateId);
    if (!templateId) throw new Error('templateId is required');
    const tpl = this.loadActiveTemplate(templateId);
    const route = (input.route ?? tpl.routeType) as RouteType;
    const res = this.sourceAcquisition.approveSourceAcquisitionRoute({ sessionId: String(input.sessionId ?? ''), route, actorId, approve: true, nowMs: input.nowMs });
    this.audit(templateId, 'used', actorId, { route, persisted: res.persisted }, this.now(input.nowMs));
    return res;
  }
}
