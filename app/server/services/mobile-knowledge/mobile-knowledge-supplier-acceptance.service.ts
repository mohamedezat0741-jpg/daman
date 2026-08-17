// Mobile Knowledge — Supplier Real-Data Acceptance (Phase MKI-14A). Backend service only.
//
// A controlled, file-level acceptance path on top of the existing MKI-11A onboarding + MKI-10B source acquisition +
// MKI-9D importer. It NEVER writes products/stock/price/POS/sales/purchases/cashbox/ledger/customer balances, NEVER
// writes governed Compatibility Studio tables, NEVER sends WhatsApp/campaign/Telegram, does NO network/scrape/image
// download. Fact persistence flows ONLY through the approve-gated MKI-9D importer (unchanged). This service's OWN
// writes are limited to acceptance lifecycle rows in mobile_knowledge_source_template_audit (existing table,
// migration 123) — NO new migration. supplier_sku stays an external reference; price/stock columns are out-of-scope.
//
// Lifecycle (encoded in audit details_json.event; action is always the CHECK-valid 'used'):
//   preview_created (in-memory only) -> approval_started -> facts_committed -> approval_completed
//                                                        \-> approval_failed
//   facts_committed without approval_completed => accepted_with_audit_reconciliation_required (read-only reconcile).
// GAP-1 rule: if facts commit but the FINAL audit write fails, we do NOT roll back and do NOT re-insert facts; we
// return `accepted_with_audit_reconciliation_required` and expose a read-only reconciliation check.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeSupplierOnboardingService } from './mobile-knowledge-supplier-onboarding.service.js';

const TTL_MS = 15 * 60 * 1000;
const AUDIT_TABLE = 'mobile_knowledge_source_template_audit';

function sha256(s: string): string { return crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex'); }
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }

export type AcceptanceStatus =
  | 'accepted'
  | 'already_accepted'
  | 'duplicate_acceptance_blocked'
  | 'accepted_with_audit_reconciliation_required'
  | 'rejected';

interface PreviewSession {
  previewId: string; supplierId: string | null; templateId: string; templateVersion: string;
  fileSha256: string; fileName: string | null; fileSize: number | null; acceptanceScope: string;
  acceptedRowCount: number; sourceSessionId: string; acceptanceKey: string;
  createdAt: string; expiresAtMs: number; consumed: boolean;
}

export interface PreviewAcceptanceInput {
  supplierId?: string; templateId: string; fileName?: string; fileSize?: number;
  rawText?: string; base64?: string; acceptanceScope?: string; nowMs?: number;
}
export interface ApproveAcceptanceInput { previewId: string; approve: boolean; actorId: string; fileSha256?: string; templateVersion?: string; acceptedRowCount?: number; nowMs?: number }
export interface ReconcileInput { supplierId?: string; fileSha256: string; templateId: string; templateVersion: string; expectedAcceptedRowCount?: number }

type Row = Record<string, unknown>;

export class MobileKnowledgeSupplierAcceptanceService {
  private readonly db: SqliteHandle;
  private readonly onboarding: MobileKnowledgeSupplierOnboardingService;
  private readonly previews = new Map<string, PreviewSession>();

  constructor(deps?: { db?: SqliteHandle; onboarding?: MobileKnowledgeSupplierOnboardingService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.onboarding = deps?.onboarding ?? new MobileKnowledgeSupplierOnboardingService({ db: this.db });
  }

  private clock(nowMs?: number): number { return typeof nowMs === 'number' ? nowMs : Date.now(); }
  private iso(nowMs?: number): string { return new Date(this.clock(nowMs)).toISOString(); }
  private sweep(now: number): void { for (const [id, s] of this.previews) if (s.consumed || now > s.expiresAtMs) this.previews.delete(id); }

  private templateVersion(templateId: string): { version: string; supplierId: string | null; sourceType: string; routeType: string; isActive: boolean } {
    const t = this.onboarding.getMappingTemplate(templateId).template as Row | null;
    if (!t) throw new Error('template not found');
    const version = sha256(`${String(t.mappingJson ?? '')}|${String(t.updatedAt ?? '')}`);
    return { version, supplierId: t.supplierId == null ? null : String(t.supplierId), sourceType: String(t.sourceType), routeType: String(t.routeType), isActive: Number(t.isActive) === 1 };
  }

  private acceptanceKey(supplierId: string | null, fileSha256: string, templateId: string, templateVersion: string, scope: string): string {
    return sha256([supplierId ?? '', fileSha256, templateId, templateVersion, scope].join('|'));
  }

  // READ-ONLY: lifecycle events for an acceptance key, parsed from audit details_json.
  private acceptanceEvents(key: string): { started: boolean; factsCommitted: boolean; completed: boolean; events: Array<{ event: string; at: string; details: Row }> } {
    const rows = this.db.prepare(`SELECT details_json AS d, created_at AS c FROM ${AUDIT_TABLE} WHERE action = 'used' AND details_json LIKE ? ORDER BY created_at`).all(`%${key}%`) as Row[];
    const events: Array<{ event: string; at: string; details: Row }> = [];
    for (const r of rows) { try { const d = JSON.parse(String(r.d ?? '{}')) as Row; if (String(d.acceptanceKey ?? '') === key) events.push({ event: String(d.event ?? ''), at: String(r.c ?? ''), details: d }); } catch { /* skip */ } }
    return {
      started: events.some((e) => e.event === 'approval_started'),
      factsCommitted: events.some((e) => e.event === 'facts_committed'),
      completed: events.some((e) => e.event === 'approval_completed'),
      events,
    };
  }

  private writeEvent(templateId: string, event: string, key: string, actorId: string | null, meta: Row, ts: string): string {
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO ${AUDIT_TABLE} (id, template_id, action, actor_id, details_json, created_at) VALUES (?, ?, 'used', ?, ?, ?)`)
      .run(id, templateId, actorId, JSON.stringify({ event, acceptanceKey: key, ...meta }), ts);
    return id;
  }

  // READ-ONLY: build the acceptance preview + provenance. Writes nothing.
  async previewAcceptance(input: PreviewAcceptanceInput): Promise<{
    ok: true; previewId: string; provenance: Record<string, unknown>; classification: Record<string, unknown>;
    diagnostics: Record<string, unknown>;
    expectedWriteCount: number; preview: unknown; quality: unknown; idempotency: { acceptanceKey: string; priorStatus: string };
    safetyChecklist: Record<string, boolean>; createdAt: string; expiresAt: string;
  }> {
    const now = this.clock(input.nowMs);
    this.sweep(now);
    const templateId = String(input?.templateId ?? '').trim();
    if (!templateId) throw new Error('templateId is required');
    const content = input.rawText != null ? String(input.rawText) : (input.base64 != null ? String(input.base64) : '');
    if (!content) throw new Error('file content (rawText or base64) is required');
    const fileSha = sha256(content);
    const tv = this.templateVersion(templateId);
    if (!tv.isActive) throw new Error('template is inactive');
    const supplierId = str(input.supplierId) ?? tv.supplierId;
    const scope = str(input.acceptanceScope) ?? 'accessory_facts';

    const analyzed = await this.onboarding.analyzeWithTemplateQuality({ templateId, fileName: str(input.fileName) ?? undefined, rawText: input.rawText, base64: input.base64, nowMs: now });
    const preview = analyzed.preview as {
      detectedType: string; detectedColumns: string[];
      accessoryRequirementCandidates: Array<{ mobileDeviceProfileId: string | null; knowledgeStatus: string; accessoryType?: string; requirementKey?: string; requirementValue?: string; deviceLabel?: string; sourceKind?: string; rowIndex?: number; supplierSku?: string | null; brand?: string | null; model?: string | null }>;
      compatibilityFactCandidates: Array<{ mobileDeviceProfileId: string | null }>; unknownColumns: string[]; outOfScopeColumns: string[]; conflicts: string[];
      rowDiagnostics: Array<{ rowIndex: number; supplierSku: string | null; brand: string | null; model: string | null; accessoryTypeRaw: string | null; accessoryType: string; accessoryTypeUnsupported: boolean; resolvedProfileId: string | null; rejectionCode: string; producedRequirementKeys: string[] }>;
    };
    const resolvedReqs = preview.accessoryRequirementCandidates.filter((c) => c.mobileDeviceProfileId);
    const resolvedCompat = preview.compatibilityFactCandidates.filter((c) => c.mobileDeviceProfileId);

    // Distinct, non-overlapping column classification. A column mapped to 'needs_review' surfaces in
    // reviewRequiredColumns (NOT unmappedColumns); truly-unmapped columns have no template entry & no recognized role.
    const tplRow = this.onboarding.getMappingTemplate(templateId).template as Row | null;
    let mapping: Record<string, string> = {};
    try { mapping = JSON.parse(String(tplRow?.mappingJson ?? '{}')); } catch { mapping = {}; }
    const reviewRequiredColumns = preview.unknownColumns.filter((h) => String(mapping[h] ?? '') === 'needs_review');
    const unmappedColumns = preview.unknownColumns.filter((h) => String(mapping[h] ?? '') !== 'needs_review');
    const mappedColumns = preview.detectedColumns.filter((h) => !preview.outOfScopeColumns.includes(h) && !preview.unknownColumns.includes(h));

    // Row-level diagnostics (MKI-14C). All READ-ONLY. rkey = normalized fact identity within the file.
    const rows = preview.rowDiagnostics ?? [];
    const rkey = (c: { mobileDeviceProfileId: string | null; accessoryType?: string; requirementKey?: string; requirementValue?: string }) => `${c.mobileDeviceProfileId}|${c.accessoryType}|${c.requirementKey}|${c.requirementValue}`;
    const firstRowByKey = new Map<string, number>();
    for (const c of resolvedReqs) { const k = rkey(c); if (!firstRowByKey.has(k)) firstRowByKey.set(k, Number(c.rowIndex ?? 0)); }
    const distinctResolved = new Set(resolvedReqs.map(rkey));

    // existing_fact_in_database: detect by NATURAL KEY (profile+type+key+value+sourceKind) — this matches the MKI-9D
    // dedup identity without depending on its internal id formula. Read-only SELECT per distinct candidate.
    const existingKeys = new Set<string>();
    for (const k of distinctResolved) {
      const c = resolvedReqs.find((x) => rkey(x) === k);
      if (!c) continue;
      const hit = this.db.prepare("SELECT id FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND accessory_type = ? AND requirement_key = ? AND requirement_value = ? AND source_kind = ? AND lifecycle_status = 'active' LIMIT 1")
        .get(String(c.mobileDeviceProfileId), String(c.accessoryType), String(c.requirementKey), String(c.requirementValue), String(c.sourceKind ?? ''));
      if (hit) existingKeys.add(k);
    }

    const rejectedReqs = preview.accessoryRequirementCandidates.filter((c) => !c.mobileDeviceProfileId);
    const unresolvedDevices = [...new Set(rejectedReqs.map((c) => String(c.deviceLabel ?? '')).filter(Boolean))];
    const totalCandidates = preview.accessoryRequirementCandidates.length;
    const acceptedDistinctFacts = distinctResolved.size - existingKeys.size;
    const skippedDuplicates = resolvedReqs.length - acceptedDistinctFacts;      // intra-file dup extras + existing-in-DB
    const rejectedRowsCount = totalCandidates - resolvedReqs.length;           // candidates whose device didn't resolve
    const duplicateRows = resolvedReqs.length - distinctResolved.size;         // intra-file normalized-fact duplicate extras
    const analyzedCandidateRows = totalCandidates;
    const reconciliationHolds = (acceptedDistinctFacts + skippedDuplicates + rejectedRowsCount) === analyzedCandidateRows;
    const acceptedRowCount = acceptedDistinctFacts;                            // distinct NEW facts that would persist

    // Rejection diagnostics (row-level, with Arabic reasons).
    const REASON_AR: Record<string, string> = {
      brand_not_found: 'العلامة التجارية غير موجودة في قاعدة المعرفة', model_not_found: 'الموديل غير موجود لهذه العلامة',
      ambiguous_model: 'الموديل غير محدد بدقة (تطابق متعدد)', unsupported_accessory_type: 'نوع ملحق غير مدعوم',
      invalid_required_field: 'حقل مطلوب ناقص أو غير صالح',
    };
    const rejectionDiagnostics = rows.filter((r) => r.rejectionCode !== 'ok').map((r) => ({ rowIndex: r.rowIndex, supplierSku: r.supplierSku, brand: r.brand, model: r.model, accessoryType: r.accessoryType, rejectionCode: r.rejectionCode, reasonAr: REASON_AR[r.rejectionCode] ?? r.rejectionCode }));

    // Duplicate diagnostics (4 distinct types).
    const duplicateDiagnostics: Array<{ type: string; currentRowNumber: number; matchingRowOrRef: string; normalizedKey: string; willBeSkipped: boolean }> = [];
    const srcSig = (r: typeof rows[number]) => `${r.brand ?? ''}|${r.model ?? ''}|${r.accessoryTypeRaw ?? ''}|${r.supplierSku ?? ''}|${r.producedRequirementKeys.join(',')}`;
    const firstSrc = new Map<string, number>(); const firstSku = new Map<string, number>();
    for (const r of rows) {
      const s = srcSig(r);
      if (firstSrc.has(s)) duplicateDiagnostics.push({ type: 'duplicate_source_row', currentRowNumber: r.rowIndex, matchingRowOrRef: `row ${firstSrc.get(s)}`, normalizedKey: s, willBeSkipped: true });
      else firstSrc.set(s, r.rowIndex);
      if (r.supplierSku) { if (firstSku.has(r.supplierSku)) duplicateDiagnostics.push({ type: 'duplicate_supplier_sku', currentRowNumber: r.rowIndex, matchingRowOrRef: `row ${firstSku.get(r.supplierSku)}`, normalizedKey: `sku=${r.supplierSku}`, willBeSkipped: true }); else firstSku.set(r.supplierSku, r.rowIndex); }
    }
    const seenFactKey = new Set<string>();
    for (const c of resolvedReqs) { const k = rkey(c); if (seenFactKey.has(k)) duplicateDiagnostics.push({ type: 'duplicate_normalized_fact', currentRowNumber: Number(c.rowIndex ?? 0), matchingRowOrRef: `row ${firstRowByKey.get(k)}`, normalizedKey: k, willBeSkipped: true }); else seenFactKey.add(k); }
    for (const k of existingKeys) duplicateDiagnostics.push({ type: 'existing_fact_in_database', currentRowNumber: firstRowByKey.get(k) ?? 0, matchingRowOrRef: 'existing DB fact', normalizedKey: k, willBeSkipped: true });

    const acceptanceKey = this.acceptanceKey(supplierId, fileSha, templateId, tv.version, scope);
    const ev = this.acceptanceEvents(acceptanceKey);
    const priorStatus = ev.completed ? 'already_accepted' : (ev.factsCommitted ? 'accepted_with_audit_reconciliation_required' : 'new');

    const previewId = crypto.randomUUID();
    const expiresAtMs = now + TTL_MS;
    this.previews.set(previewId, {
      previewId, supplierId, templateId, templateVersion: tv.version, fileSha256: fileSha, fileName: str(input.fileName),
      fileSize: typeof input.fileSize === 'number' ? input.fileSize : null, acceptanceScope: scope,
      acceptedRowCount, sourceSessionId: analyzed.sessionId, acceptanceKey, createdAt: this.iso(now), expiresAtMs, consumed: false,
    });

    return {
      ok: true, previewId,
      provenance: {
        supplierId, templateId, templateVersion: tv.version, fileName: str(input.fileName), fileSize: input.fileSize ?? null,
        fileSha256: fileSha, detectedType: preview.detectedType, templateSourceType: tv.sourceType, routeType: tv.routeType,
        acceptanceScope: scope, typeMismatch: analyzed.typeMismatch, acceptedRowCount,
      },
      classification: {
        // Distinct, non-overlapping column sets: mapped ∪ outOfScope ∪ reviewRequired ∪ unmapped == detectedColumns.
        mappedColumns,
        outOfScopeColumns: preview.outOfScopeColumns,
        reviewRequiredColumns,
        unmappedColumns,
        ignoredOutOfScopeColumns: preview.outOfScopeColumns, // backward-compat alias
        allowedAccessoryRequirements: resolvedReqs.length,
        distinctResolvedRequirements: distinctResolved.size,
        needsReviewCandidates: preview.accessoryRequirementCandidates.filter((c) => c.knowledgeStatus === 'needs_review').length,
        compatibilityCandidates: preview.compatibilityFactCandidates.length,
        rejectedRows: rejectedReqs.length,
        unresolvedDevices,
        duplicateRows,
        forbiddenMappingDetected: false,
        conflicts: preview.conflicts,
      },
      diagnostics: {
        rejectionDiagnostics,
        duplicateDiagnostics,
        reconciliation: {
          analyzedCandidateRows, acceptedDistinctFacts, skippedDuplicates, rejectedRows: rejectedRowsCount,
          equation: `${acceptedDistinctFacts} accepted + ${skippedDuplicates} skipped + ${rejectedRowsCount} rejected = ${analyzedCandidateRows} analyzed`,
          holds: reconciliationHolds,
        },
        existingInDatabaseCount: existingKeys.size,
      },
      expectedWriteCount: acceptedRowCount,
      preview: analyzed.preview, quality: analyzed.quality,
      idempotency: { acceptanceKey, priorStatus },
      safetyChecklist: { pricesStockIgnored: true, supplierSkuExternalOnly: true, compatibilityCandidatesAdvisoryOnly: true, noProductWrite: true, noGovernedCompatibilityWrite: true },
      createdAt: this.iso(now), expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  rejectAcceptance(input: { previewId: string }): { rejected: boolean } {
    return { rejected: this.previews.delete(String(input?.previewId ?? '')) };
  }

  // READ-ONLY (MKI-15R): list acceptance/template audit events for the سجل العمليات page. SELECT-only over the
  // EXISTING audit table (migration 123) — no writes, no new tables. Renderer filters are applied here so the UI
  // never needs to paste hashes as the primary path; SHA remains an optional advanced filter.
  listAcceptanceAuditEvents(input?: { limit?: number; templateId?: string; actorId?: string; event?: string; fileSha256?: string; supplierId?: string; dateFrom?: string; dateTo?: string }): {
    ok: true; events: Array<{ id: string; at: string; actorId: string | null; templateId: string | null; event: string; fileName: string | null; fileSha256: string | null; supplierId: string | null; templateVersion: string | null; acceptedRowCount: number | null; acceptanceKey: string | null; inserted: number | null; skipped: number | null; error: string | null }>;
  } {
    const limit = Math.max(1, Math.min(200, Number(input?.limit ?? 50)));
    const clauses: string[] = ["action = 'used'"]; const params: unknown[] = [];
    if (str(input?.templateId)) { clauses.push('template_id = ?'); params.push(str(input?.templateId)); }
    if (str(input?.actorId)) { clauses.push('actor_id = ?'); params.push(str(input?.actorId)); }
    if (str(input?.dateFrom)) { clauses.push('created_at >= ?'); params.push(str(input?.dateFrom)); }
    if (str(input?.dateTo)) { clauses.push('created_at <= ?'); params.push(str(input?.dateTo)); }
    const rows = this.db.prepare(`SELECT id, template_id AS tid, actor_id AS aid, details_json AS d, created_at AS c FROM ${AUDIT_TABLE} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...params, limit * 3) as Row[];
    const events: Array<{ id: string; at: string; actorId: string | null; templateId: string | null; event: string; fileName: string | null; fileSha256: string | null; supplierId: string | null; templateVersion: string | null; acceptedRowCount: number | null; acceptanceKey: string | null; inserted: number | null; skipped: number | null; error: string | null }> = [];
    const wantEvent = str(input?.event); const wantSha = str(input?.fileSha256); const wantSupplier = str(input?.supplierId);
    for (const r of rows) {
      if (events.length >= limit) break;
      let d: Row = {};
      try { d = JSON.parse(String(r.d ?? '{}')) as Row; } catch { d = {}; }
      const event = str(d.event) ?? (str(d.route) ? `template_route_${String(d.route)}` : 'template_used');
      if (wantEvent && event !== wantEvent) continue;
      if (wantSha && String(d.fileSha256 ?? '') !== wantSha) continue;
      if (wantSupplier && String(d.supplierId ?? '') !== wantSupplier) continue;
      events.push({
        id: String(r.id), at: String(r.c ?? ''), actorId: r.aid == null ? null : String(r.aid), templateId: r.tid == null ? null : String(r.tid),
        event, fileName: str(d.fileName), fileSha256: str(d.fileSha256), supplierId: str(d.supplierId), templateVersion: str(d.templateVersion),
        acceptedRowCount: d.acceptedRowCount == null ? null : Number(d.acceptedRowCount), acceptanceKey: str(d.acceptanceKey),
        inserted: d.inserted == null ? null : Number(d.inserted), skipped: d.skipped == null ? null : Number(d.skipped), error: str(d.error),
      });
    }
    return { ok: true, events };
  }

  // READ-ONLY reconciliation from audit events (+ evidence). Never writes.
  reconcileAcceptance(input: ReconcileInput): { ok: true; status: 'not_accepted' | 'facts_committed_pending_audit' | 'completed'; acceptanceKey: string; evidence: Record<string, unknown> } {
    const key = this.acceptanceKey(str(input.supplierId), String(input.fileSha256), String(input.templateId), String(input.templateVersion), 'accessory_facts');
    const ev = this.acceptanceEvents(key);
    const status = ev.completed ? 'completed' : (ev.factsCommitted ? 'facts_committed_pending_audit' : 'not_accepted');
    return { ok: true, status, acceptanceKey: key, evidence: { started: ev.started, factsCommitted: ev.factsCommitted, completed: ev.completed, events: ev.events.map((e) => ({ event: e.event, at: e.at })) } };
  }

  // The persistence entry point. approve===true + actorId required. Re-verifies provenance server-side, enforces
  // file-level idempotency, writes lifecycle audit, and routes facts ONLY through the approve-gated MKI-9D importer.
  approveAcceptance(input: ApproveAcceptanceInput): { ok: true; status: AcceptanceStatus; message: string; result: Record<string, unknown>; reconciliation?: Record<string, unknown> } {
    if (input?.approve !== true) throw new Error('approveAcceptance requires approve===true');
    const actorId = String(input?.actorId ?? '').trim();
    if (!actorId) throw new Error('approveAcceptance requires actorId');
    const now = this.clock(input.nowMs);
    const session = this.previews.get(String(input?.previewId ?? ''));
    if (!session) throw new Error('unknown_or_expired_preview');
    if (now > session.expiresAtMs) { this.previews.delete(session.previewId); throw new Error('unknown_or_expired_preview'); }
    if (session.consumed) return { ok: true, status: 'duplicate_acceptance_blocked', message: 'preview already consumed', result: {} };

    // Server-side re-verification (renderer values are not trusted).
    if (input.fileSha256 != null && String(input.fileSha256) !== session.fileSha256) return { ok: true, status: 'rejected', message: 'file hash changed since preview', result: {} };
    if (input.acceptedRowCount != null && Number(input.acceptedRowCount) !== session.acceptedRowCount) return { ok: true, status: 'rejected', message: 'accepted row count changed since preview', result: {} };
    const tvNow = this.templateVersion(session.templateId);
    if (tvNow.version !== session.templateVersion) return { ok: true, status: 'rejected', message: 'template changed since preview', result: {} };
    if (input.templateVersion != null && String(input.templateVersion) !== session.templateVersion) return { ok: true, status: 'rejected', message: 'template version mismatch', result: {} };

    const key = session.acceptanceKey;
    const meta: Row = { supplierId: session.supplierId, templateId: session.templateId, templateVersion: session.templateVersion, fileSha256: session.fileSha256, fileName: session.fileName, fileSize: session.fileSize, acceptanceScope: session.acceptanceScope, acceptedRowCount: session.acceptedRowCount, previewId: session.previewId, actorId };

    // File-level idempotency (before any write).
    const pre = this.acceptanceEvents(key);
    if (pre.completed) { session.consumed = true; return { ok: true, status: 'already_accepted', message: 'file already accepted for this supplier/template/version', result: {}, reconciliation: this.reconcileAcceptance({ supplierId: session.supplierId ?? undefined, fileSha256: session.fileSha256, templateId: session.templateId, templateVersion: session.templateVersion }).evidence }; }
    if (pre.factsCommitted) { session.consumed = true; return { ok: true, status: 'accepted_with_audit_reconciliation_required', message: 'facts already committed; final audit pending reconciliation', result: {}, reconciliation: this.reconcileAcceptance({ supplierId: session.supplierId ?? undefined, fileSha256: session.fileSha256, templateId: session.templateId, templateVersion: session.templateVersion }).evidence }; }

    // approval_started
    this.writeEvent(session.templateId, 'approval_started', key, actorId, meta, this.iso(now));

    // Persist facts ONLY via the approve-gated MKI-9D path (its own atomic transaction). No MKI-9D changes here.
    let approveResult: { persisted: boolean; result: Record<string, unknown> };
    try {
      approveResult = this.onboarding.approveWithTemplateRoute({ templateId: session.templateId, sessionId: session.sourceSessionId, route: 'accessory_facts', actorId, approve: true, nowMs: now });
    } catch (e) {
      this.writeEvent(session.templateId, 'approval_failed', key, actorId, { ...meta, error: (e as Error).message }, this.iso(now));
      session.consumed = true;
      return { ok: true, status: 'rejected', message: `fact persistence failed and was rolled back: ${(e as Error).message}`, result: {} };
    }

    const approve = (approveResult.result?.approve ?? {}) as Row;
    // facts_committed
    this.writeEvent(session.templateId, 'facts_committed', key, actorId, { ...meta, inserted: approve.inserted ?? null, skipped: approve.skipped ?? null }, this.iso(now));

    // approval_completed (GAP-1: if this final audit fails, do NOT roll back / re-insert; require reconciliation).
    try {
      this.writeEvent(session.templateId, 'approval_completed', key, actorId, { ...meta, inserted: approve.inserted ?? null, skipped: approve.skipped ?? null }, this.iso(now));
    } catch (e) {
      session.consumed = true;
      return { ok: true, status: 'accepted_with_audit_reconciliation_required', message: `facts committed; final audit write failed: ${(e as Error).message}`, result: { approve }, reconciliation: { factsCommitted: true, completed: false } };
    }

    session.consumed = true;
    return { ok: true, status: 'accepted', message: `accepted file for supplier ${session.supplierId ?? '(default)'}; facts routed via MKI-9D`, result: { approve, acceptanceKey: key } };
  }
}
