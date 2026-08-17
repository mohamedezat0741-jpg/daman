// MKI-15R: shared acceptance-flow state + pure review-row builder. The flow state lives in the Workspace root so
// the user can move between «استيراد الملفات» و«مركز المراجعة» without losing the preview. Pure module — no bridge
// calls, no persistence, no side effects.

import type {
  DuplicateDiag, IntakeFile, MappingSuggestionResult, PreviewResult, ReviewClassification, ReviewRow, Template,
} from '../components/supplier-acceptance-view-types';

export interface SupplierOption { id: string; supplierName: string; supplierCode: string | null; sourceKind: string; isActive: boolean }

// One shared object + one setter — pages read what they need and update via patch().
export interface AcceptanceFlowState {
  supplierId: string;            // '' = بدون مورد محدد
  templates: Template[];
  suppliers: SupplierOption[];
  templateId: string;
  intake: IntakeFile | null;
  preview: PreviewResult | null;
  suggestions: MappingSuggestionResult | null;
}
export const EMPTY_FLOW: AcceptanceFlowState = {
  supplierId: '', templates: [], suppliers: [], templateId: '', intake: null, preview: null, suggestions: null,
};
export type FlowPatch = Partial<AcceptanceFlowState>;

// Invalidation rule (unchanged from MKI-15): any file/template change kills preview + suggestions so a stale
// approval can never be reused. The Review Center additionally re-checks expiry/hash/version before approve.
export function invalidateDerived(patch: FlowPatch): FlowPatch {
  return { ...patch, preview: null, suggestions: null };
}

// Join the read-only preview diagnostics into one review row per SOURCE row.
export function buildReviewRows(p: PreviewResult): ReviewRow[] {
  const rows = p.preview?.rowDiagnostics ?? [];
  const rejByRow = new Map(p.diagnostics.rejectionDiagnostics.map((r) => [r.rowIndex, r]));
  const dupByRow = new Map<number, DuplicateDiag>();
  const existingRows = new Set<number>();
  for (const d of p.diagnostics.duplicateDiagnostics) {
    if (d.type === 'existing_fact_in_database') existingRows.add(d.currentRowNumber);
    else if (!dupByRow.has(d.currentRowNumber)) dupByRow.set(d.currentRowNumber, d);
  }
  return rows.map((r) => {
    const rej = rejByRow.get(r.rowIndex);
    const dup = dupByRow.get(r.rowIndex) ?? null;
    const existsInDb = existingRows.has(r.rowIndex);
    let classification: ReviewClassification;
    if (rej) classification = r.rejectionCode === 'invalid_required_field' ? 'unassigned' : 'rejected';
    else if (dup) classification = 'duplicate';
    else if (existsInDb) classification = 'existing_db';
    else if (r.accessoryTypeUnsupported) classification = 'review_required';
    else classification = 'accepted';
    const facts = (r.producedRequirements ?? []).map((f) => `${f.requirementKey}=${f.requirementValue}`).join(', ');
    return {
      rowIndex: r.rowIndex, supplierSku: r.supplierSku, brand: r.brand, model: r.model,
      accessoryType: r.accessoryType || r.accessoryTypeRaw || '',
      normalizedFacts: facts,
      classification,
      rejectionCode: rej ? rej.rejectionCode : null,
      reasonAr: rej ? rej.reasonAr : null,
      duplicateType: dup ? dup.type : (existsInDb ? 'existing_fact_in_database' : null),
      matchingRowOrRef: dup ? dup.matchingRowOrRef : (existsInDb ? 'حقيقة موجودة مسبقًا' : null),
      existsInDb,
      willBeSkipped: !!rej || !!dup || existsInDb,
      reviewRequired: classification === 'review_required',
      acceptedFactsCount: classification === 'accepted' ? r.producedRequirementKeys.length : 0,
    };
  });
}

// MKI-15X: LOCAL sample extraction for the Template Studio — pure, display-only, no bridge, no persistence.
// Reads the ALREADY-LOADED local file text (CSV/JSON only; XLSX/HTML samples are not extracted locally) and
// returns up to `limit` non-empty sample values per header plus a non-empty row count per header.
export function extractColumnSamples(intake: IntakeFile | null, limit = 3): Map<string, { samples: string[]; nonEmptyCount: number }> {
  const out = new Map<string, { samples: string[]; nonEmptyCount: number }>();
  const text = intake?.rawText;
  if (!text) return out;
  const push = (h: string, v: string) => {
    const cur = out.get(h) ?? { samples: [], nonEmptyCount: 0 };
    const s = String(v ?? '').trim();
    if (s) { cur.nonEmptyCount += 1; if (cur.samples.length < limit) cur.samples.push(s.slice(0, 60)); }
    out.set(h, cur);
  };
  try {
    if (intake.detectedKind === 'json') {
      const data = JSON.parse(text);
      const arr: unknown[] = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray((data as { rows?: unknown[] }).rows) ? (data as { rows: unknown[] }).rows : []);
      for (const row of arr.slice(0, 500)) {
        if (!row || typeof row !== 'object') continue;
        for (const [k, v] of Object.entries(row as Record<string, unknown>)) push(k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''));
      }
      return out;
    }
    if (intake.detectedKind === 'csv') {
      const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length > 0).slice(0, 501);
      if (lines.length < 2) return out;
      const delim = lines[0].split(';').length > lines[0].split(',').length ? ';' : ',';
      const headers = lines[0].split(delim).map((h) => h.trim().replace(/^"|"$/g, ''));
      for (let i = 1; i < lines.length; i += 1) {
        const cells = lines[i].split(delim);
        for (let c = 0; c < headers.length; c += 1) push(headers[c], (cells[c] ?? '').replace(/^"|"$/g, ''));
      }
    }
  } catch { /* display-only best effort */ }
  return out;
}

export const REVIEW_CLASS_AR: Record<ReviewClassification, { label: string; tone: 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet' | 'slate' }> = {
  accepted: { label: 'مقبول', tone: 'emerald' },
  rejected: { label: 'مرفوض', tone: 'rose' },
  duplicate: { label: 'مكرر', tone: 'amber' },
  existing_db: { label: 'موجود مسبقًا', tone: 'cyan' },
  review_required: { label: 'يحتاج مراجعة', tone: 'violet' },
  unassigned: { label: 'غير معيّن', tone: 'slate' },
};
