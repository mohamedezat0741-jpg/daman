// Phase MKI-15: shared view-model types for the Supplier Acceptance workspace (intake + suggestions + review).
// Types only — no bridge calls, no side effects. The orchestrator (SupplierAcceptanceBatch) owns all IPC.

export interface Template { id: string; templateName: string; sourceType: string; mappingJson?: string | null }

export interface Provenance {
  supplierId: string | null; templateId: string; templateVersion: string; fileName: string | null;
  fileSha256: string; detectedType: string; acceptanceScope: string; typeMismatch: boolean; acceptedRowCount: number;
}
export interface Classification {
  mappedColumns: string[]; outOfScopeColumns: string[]; reviewRequiredColumns: string[]; unmappedColumns: string[];
  compatibilityCandidates: number; rejectedRows: number; duplicateRows: number; distinctResolvedRequirements: number;
  unresolvedDevices: string[]; conflicts: string[];
}
export interface RejectionDiag { rowIndex: number; supplierSku: string | null; brand: string | null; model: string | null; accessoryType: string; rejectionCode: string; reasonAr: string }
export interface DuplicateDiag { type: string; currentRowNumber: number; matchingRowOrRef: string; normalizedKey: string; willBeSkipped: boolean }
export interface Reconciliation { analyzedCandidateRows: number; acceptedDistinctFacts: number; skippedDuplicates: number; rejectedRows: number; equation: string; holds: boolean }
export interface Diagnostics { rejectionDiagnostics: RejectionDiag[]; duplicateDiagnostics: DuplicateDiag[]; reconciliation: Reconciliation; existingInDatabaseCount: number }
export interface RowDiagnostic {
  rowIndex: number; supplierSku: string | null; brand: string | null; model: string | null;
  accessoryTypeRaw: string | null; accessoryType: string; accessoryTypeUnsupported: boolean;
  resolvedProfileId: string | null; rejectionCode: string; producedRequirementKeys: string[];
  producedRequirements?: Array<{ requirementKey: string; requirementValue: string }>;
}
export interface AnalyzedPreview { detectedType: string; detectedColumns: string[]; rowCount: number; rowDiagnostics?: RowDiagnostic[] }
export interface PreviewResult {
  previewId: string; provenance: Provenance; classification: Classification; diagnostics: Diagnostics;
  expectedWriteCount: number; preview: AnalyzedPreview;
  idempotency: { acceptanceKey: string; priorStatus: string }; safetyChecklist: Record<string, boolean>;
  createdAt: string; expiresAt: string;
}

// ---- Workstream A: local file intake (renderer-local read ONLY — no upload, no network, no directory scan) ----
export type IntakeKind = 'csv' | 'json' | 'txt' | 'html' | 'xlsx';
export interface IntakeFile {
  mode: 'file' | 'paste';
  fileName: string;
  fileSize: number;
  extension: string;      // lowercased, without dot
  detectedKind: IntakeKind;
  rawText?: string;       // csv / json / txt / html
  base64?: string;        // xlsx only
}
// UI-side mirrors of the backend MKI-10B limits (MAX_TEXT / MAX_BASE64 in mobile-knowledge-source-acquisition.service.ts).
export const INTAKE_MAX_TEXT = 2_000_000;
export const INTAKE_MAX_BASE64 = 10_000_000;
export const INTAKE_ALLOWED_EXTENSIONS: Record<string, IntakeKind> = {
  csv: 'csv', json: 'json', txt: 'txt', html: 'html', htm: 'html', xlsx: 'xlsx',
};
export type IntakeState =
  | 'no_file'            // لا يوجد ملف محدد
  | 'ready_for_preview'  // الملف جاهز للمعاينة
  | 'analyzing'          // جارٍ التحليل
  | 'preview_ok'         // Preview ناجح
  | 'preview_rejected'   // Preview مرفوض
  | 'oversized'          // الملف أكبر من الحد
  | 'unsupported';       // النوع غير مدعوم

// ---- Workstream B: read-only mapping suggestions ----
export interface MappingSuggestion {
  sourceHeader: string; suggestedTarget: string | null;
  classification: 'mapped' | 'out_of_scope' | 'needs_review' | 'unmapped';
  confidence: 'high' | 'medium' | 'low';
  reasonAr: string; reasonEn: string; requiresManualDecision: boolean; alreadyInTemplate: boolean; duplicateTargetWith: string[];
}
export interface MappingSuggestionResult {
  suggestions: MappingSuggestion[];
  summary: {
    total: number; mapped: number; outOfScope: number; needsReview: number; unmapped: number;
    highConfidence: number; mediumConfidence: number; lowConfidence: number;
    duplicateTargets: Array<{ target: string; headers: string[] }>;
  };
}

// ---- Workstream C: review decision rows (joined view of rowDiagnostics + rejection/duplicate/existing info) ----
export type ReviewClassification = 'accepted' | 'rejected' | 'duplicate' | 'existing_db' | 'review_required' | 'unassigned';
export interface ReviewRow {
  rowIndex: number;
  supplierSku: string | null;
  brand: string | null;
  model: string | null;
  accessoryType: string;
  normalizedFacts: string;                 // "connector_type=usb_c، min_wattage=25"
  classification: ReviewClassification;
  rejectionCode: string | null;
  reasonAr: string | null;
  duplicateType: string | null;
  matchingRowOrRef: string | null;
  existsInDb: boolean;
  willBeSkipped: boolean;
  reviewRequired: boolean;
  acceptedFactsCount: number;
}
