// Mobile Knowledge — Supplier Data Quality Dashboard (Phase MKI-13A). Backend service, READ-ONLY.
//
// Computes an advisory review dashboard from the persisted supplier/template/audit tables (SELECT only) plus the
// pure quality-scoring service and the read-only analyzeWithTemplateQuality route. It performs NO DB writes, NO
// network, NO scraping, NO image download. It NEVER approves imports, creates products, mutates stock/price/POS/
// sales/cashbox/ledger, never writes Compatibility Studio governed tables, and never sends WhatsApp/campaign/
// Telegram. Statuses are advisory only — nothing is ever marked auto_approved / governed / production_auto_import.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeSupplierOnboardingService } from './mobile-knowledge-supplier-onboarding.service.js';
import { detectCrossSupplierConflicts, type SupplierQualityMetrics } from './mobile-knowledge-supplier-quality.service.js';

export type RecommendedAction =
  | 'ready_for_real_files_with_review'
  | 'ready_for_review'
  | 'needs_mapping_improvement'
  | 'conflict_review_required'
  | 'unsafe_rejected'
  | 'inactive';

interface RecommendInput { safetyScore: number; mappingCoveragePercent: number; unknownColumns: number; conflictCount: number; sourceUnsupported?: boolean }

// Deterministic, advisory-only readiness. Never yields an auto-approve / governed / production-auto-import status.
export function computeRecommendedAction(m: RecommendInput): RecommendedAction {
  if (m.sourceUnsupported || m.safetyScore < 40) return 'unsafe_rejected';
  if (m.conflictCount > 0) return 'conflict_review_required';
  if (m.mappingCoveragePercent >= 85 && m.safetyScore >= 85 && m.conflictCount === 0) return 'ready_for_real_files_with_review';
  if (m.mappingCoveragePercent >= 70 && m.safetyScore >= 70) return 'ready_for_review';
  return 'needs_mapping_improvement';
}

const RISK_WARNINGS = [
  'This dashboard does not create products.',
  'Prices and stock are ignored (out-of-scope).',
  'Supplier SKU is an external reference only — never a product id.',
  'Compatibility candidates are not governed approvals.',
  'Imports still require explicit approval in the Supplier Onboarding Wizard.',
  'Conflicts must be reviewed before approval.',
];

export interface DashboardSampleInput { supplierId?: string; templateId: string; rawText?: string; base64?: string; fileName?: string }

export interface SupplierDashboardCard {
  supplierId: string; supplierName: string; supplierCode: string | null; sourceKind: string; isActive: boolean;
  activeTemplateCount: number; inactiveTemplateCount: number; lastUsedAt: string | null;
  qualityStatus: string | null; mappingCoveragePercent: number | null; safetyScore: number | null;
  totalRows: number | null; detectedColumns: number | null; mappedColumns: number | null; unknownColumns: number | null;
  outOfScopeColumns: number | null; candidateCount: number | null; conflictCount: number;
  insertedFactCount: number | null; duplicateSkippedCount: number | null;
  recommendedAction: RecommendedAction; riskWarnings: string[];
}

type Row = Record<string, unknown>;

export class MobileKnowledgeSupplierQualityDashboardService {
  private readonly db: SqliteHandle;
  private readonly onboarding: MobileKnowledgeSupplierOnboardingService;

  constructor(deps?: { db?: SqliteHandle; onboarding?: MobileKnowledgeSupplierOnboardingService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.onboarding = deps?.onboarding ?? new MobileKnowledgeSupplierOnboardingService({ db: this.db });
  }

  private lastUsedByTemplate(): Map<string, string> {
    const rows = this.db.prepare(`SELECT template_id AS tid, MAX(created_at) AS lastUsed FROM mobile_knowledge_source_template_audit WHERE action = 'used' AND template_id IS NOT NULL GROUP BY template_id`).all() as Row[];
    const out = new Map<string, string>();
    for (const r of rows) out.set(String(r.tid), String(r.lastUsed));
    return out;
  }

  // READ-ONLY: analyze one template sample and return template metadata + quality. Writes nothing.
  async getSupplierTemplateQualitySummary(input: DashboardSampleInput): Promise<{ ok: true; templateId: string; typeMismatch: boolean; quality: SupplierQualityMetrics; recommendedAction: RecommendedAction }> {
    const r = await this.onboarding.analyzeWithTemplateQuality({ templateId: input.templateId, rawText: input.rawText, base64: input.base64, fileName: input.fileName });
    const q = r.quality;
    const recommendedAction = computeRecommendedAction({ safetyScore: q.safetyScore, mappingCoveragePercent: q.mappingCoveragePercent, unknownColumns: q.unknownColumns, conflictCount: q.conflictCount, sourceUnsupported: r.typeMismatch && q.candidateCount === 0 });
    return { ok: true, templateId: r.templateId, typeMismatch: r.typeMismatch, quality: q, recommendedAction };
  }

  // READ-ONLY: cross-supplier conflict summary computed from provided samples. Report-level, non-destructive.
  async getSupplierConflictSummary(input: { samples?: Array<DashboardSampleInput & { supplierName?: string }> }): Promise<{ ok: true; conflicts: Array<{ deviceLabel: string; accessoryType: string; requirementKey: string; values: Array<{ value: string; supplier: string }>; severity: 'low' | 'medium' | 'high'; action: 'needs_review' | 'skip_import' | 'verify_in_compatibility_studio' }> }> {
    const samples = input?.samples ?? [];
    const entries: Array<{ supplier: string; preview: unknown }> = [];
    for (const s of samples) {
      const r = await this.onboarding.analyzeWithTemplateQuality({ templateId: s.templateId, rawText: s.rawText, base64: s.base64, fileName: s.fileName });
      entries.push({ supplier: String(s.supplierName ?? s.templateId), preview: r.preview });
    }
    const raw = detectCrossSupplierConflicts(entries as Parameters<typeof detectCrossSupplierConflicts>[0]);
    const conflicts = raw.map((c) => {
      const severity: 'low' | 'medium' | 'high' = c.values.length >= 3 ? 'high' : c.requirementKey === 'connector_type' ? 'high' : 'medium';
      const action: 'needs_review' | 'skip_import' | 'verify_in_compatibility_studio' = severity === 'high' ? 'verify_in_compatibility_studio' : 'needs_review';
      return { deviceLabel: c.deviceLabel, accessoryType: c.accessoryType, requirementKey: c.requirementKey, values: c.values, severity, action };
    });
    return { ok: true, conflicts };
  }

  // READ-ONLY: full dashboard — persisted library metadata + optional live quality from provided samples.
  async getSupplierQualityDashboard(input?: { samples?: DashboardSampleInput[] }): Promise<{ ok: true; suppliers: SupplierDashboardCard[]; riskWarnings: string[]; conflictCount: number }> {
    const suppliers = this.onboarding.listSupplierProfiles({ includeInactive: true }).suppliers as Row[];
    const templates = this.onboarding.listMappingTemplates({ includeInactive: true }).templates as Row[];
    const lastUsed = this.lastUsedByTemplate();
    const samples = input?.samples ?? [];

    // analyze samples read-only, keyed by templateId
    const analyzed = new Map<string, { quality: SupplierQualityMetrics; preview: unknown; supplierName: string }>();
    const templateSupplier = new Map<string, string>();
    for (const t of templates) templateSupplier.set(String(t.id), String(t.supplierId ?? ''));
    const supplierName = new Map<string, string>();
    for (const s of suppliers) supplierName.set(String(s.id), String(s.supplierName));
    for (const s of samples) {
      const r = await this.onboarding.analyzeWithTemplateQuality({ templateId: s.templateId, rawText: s.rawText, base64: s.base64, fileName: s.fileName });
      analyzed.set(String(s.templateId), { quality: r.quality, preview: r.preview, supplierName: supplierName.get(templateSupplier.get(String(s.templateId)) ?? '') ?? String(s.templateId) });
    }
    // cross-supplier conflicts among analyzed samples
    const conflictEntries = [...analyzed.values()].map((a) => ({ supplier: a.supplierName, preview: a.preview }));
    const conflicts = detectCrossSupplierConflicts(conflictEntries as Parameters<typeof detectCrossSupplierConflicts>[0]);
    const conflictSuppliers = new Map<string, number>();
    for (const c of conflicts) for (const v of c.values) conflictSuppliers.set(v.supplier, (conflictSuppliers.get(v.supplier) ?? 0) + 1);

    const cards: SupplierDashboardCard[] = suppliers.map((s) => {
      const sid = String(s.id);
      const myTemplates = templates.filter((t) => String(t.supplierId ?? '') === sid);
      const active = myTemplates.filter((t) => Number(t.isActive) === 1);
      const inactive = myTemplates.filter((t) => Number(t.isActive) !== 1);
      let lastUsedAt: string | null = null;
      for (const t of myTemplates) { const lu = lastUsed.get(String(t.id)); if (lu && (!lastUsedAt || lu > lastUsedAt)) lastUsedAt = lu; }
      // pick the first analyzed template belonging to this supplier
      const analyzedTpl = active.map((t) => analyzed.get(String(t.id))).find(Boolean);
      const conflictCount = conflictSuppliers.get(String(s.supplierName)) ?? 0;

      let card: SupplierDashboardCard = {
        supplierId: sid, supplierName: String(s.supplierName), supplierCode: s.supplierCode == null ? null : String(s.supplierCode),
        sourceKind: String(s.sourceKind), isActive: Number(s.isActive) === 1,
        activeTemplateCount: active.length, inactiveTemplateCount: inactive.length, lastUsedAt,
        qualityStatus: null, mappingCoveragePercent: null, safetyScore: null, totalRows: null, detectedColumns: null,
        mappedColumns: null, unknownColumns: null, outOfScopeColumns: null, candidateCount: null, conflictCount,
        insertedFactCount: null, duplicateSkippedCount: null,
        recommendedAction: (Number(s.isActive) !== 1 || active.length === 0) ? 'inactive' : 'needs_mapping_improvement',
        riskWarnings: RISK_WARNINGS,
      };
      if (analyzedTpl && Number(s.isActive) === 1) {
        const q = analyzedTpl.quality;
        card = {
          ...card, qualityStatus: q.recommendedStatus, mappingCoveragePercent: q.mappingCoveragePercent, safetyScore: q.safetyScore,
          totalRows: q.totalRows, detectedColumns: q.detectedColumns, mappedColumns: q.mappedColumns, unknownColumns: q.unknownColumns,
          outOfScopeColumns: q.outOfScopeColumns, candidateCount: q.candidateCount, insertedFactCount: q.insertedFactCount, duplicateSkippedCount: q.duplicateSkippedCount,
          recommendedAction: computeRecommendedAction({ safetyScore: q.safetyScore, mappingCoveragePercent: q.mappingCoveragePercent, unknownColumns: q.unknownColumns, conflictCount }),
        };
      } else if (active.length > 0 && Number(s.isActive) === 1) {
        card.recommendedAction = 'ready_for_review'; // has an active template, awaiting a sample
      }
      return card;
    });

    return { ok: true, suppliers: cards, riskWarnings: RISK_WARNINGS, conflictCount: conflicts.length };
  }
}
