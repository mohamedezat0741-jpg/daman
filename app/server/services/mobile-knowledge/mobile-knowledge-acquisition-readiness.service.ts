// Mobile Knowledge — Governed Local Acquisition Pipeline Readiness & Controlled Import PREVIEW (MKI-16K).
//
// A READ-ONLY readiness/preview layer. It DISCOVERS allowlisted LOCAL files (server-side allowlist only — never an
// arbitrary path from the renderer), computes SHA-256, detects duplicates against mk_raw_documents, assesses the
// source tier, detects CIRCULAR evidence (a file that is the very import origin of a legacy value), gauges parser +
// extraction readiness, PREVIEWS candidate claims IN MEMORY (never inserted), and matches files to the open
// evidence requests. It performs NO live import: no INSERT/UPDATE/DELETE, no source/job/document/claim creation, no
// Ollama execution, no network, no scraping, no downloads. It only reads local text files + issues SELECT queries.
// A static guard proves the zero-write / no-network / allowlist bounds.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { resolveCanonicalKey, FIELD_CATALOG } from './mobile-knowledge-field-catalog.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

// ── server-side ALLOWLIST (bounded discovery — never a renderer path, never a full-disk scan) ──
const ALLOWED_DIRS = Object.freeze(['docs/mobile-knowledge/source-acquisition-fixtures']);
const ALLOWED_EXT = new Set(['.csv', '.txt', '.json']);
const EXCLUDE_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'backups', 'data', 'logs', 'screenshots', 'tmp', 'temp']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;   // 5 MB hard cap
const MAX_FILES = 100;                     // bounded scan
const MAX_PREVIEW_ROWS = 50;               // bounded candidate-claim preview

function repoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (fs.existsSync(path.join(dir, 'package.json'))) return dir; dir = path.dirname(dir); }
  return process.cwd();
}
const ROOT = repoRoot();

export interface LocalFile {
  fileId: string; relativePath: string; fileName: string; extension: string; mime: string; size: number;
  sha256: string; parserEligible: boolean; oversized: boolean;
}
export type ImportDecision =
  | 'ready_for_controlled_import' | 'ready_for_source_registration_only' | 'reuse_existing_document' | 'blocked_duplicate'
  | 'blocked_circular_evidence' | 'blocked_insufficient_tier' | 'blocked_wrong_scope' | 'blocked_missing_identity'
  | 'blocked_missing_unit' | 'blocked_semantic_ambiguity' | 'blocked_parser_unsupported' | 'defer';

export class MobileKnowledgeAcquisitionReadinessService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  // ---- discovery (allowlisted, bounded) ----
  private discoverPaths(): string[] {
    const out: string[] = [];
    const walk = (abs: string, depth: number) => {
      if (out.length >= MAX_FILES || depth > 6) return;
      let entries: fs.Dirent[]; try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (out.length >= MAX_FILES) break;
        if (e.isDirectory()) { if (!EXCLUDE_DIRS.has(e.name)) walk(path.join(abs, e.name), depth + 1); continue; }
        const ext = path.extname(e.name).toLowerCase();
        if (ALLOWED_EXT.has(ext)) out.push(path.join(abs, e.name));
      }
    };
    for (const d of ALLOWED_DIRS) { const abs = path.join(ROOT, d); if (fs.existsSync(abs)) walk(abs, 0); }
    return out.sort();
  }
  private mimeFor(ext: string): string { return ext === '.csv' ? 'text/csv' : ext === '.json' ? 'application/json' : 'text/plain'; }
  private toLocalFile(abs: string): LocalFile | null {
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    // defence in depth: the resolved path MUST stay inside an allowlisted dir
    if (!ALLOWED_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))) return null;
    let sizeStat: fs.Stats; try { sizeStat = fs.statSync(abs); } catch { return null; }
    const ext = path.extname(abs).toLowerCase();
    const oversized = sizeStat.size > MAX_FILE_BYTES;
    const content = oversized ? '' : (() => { try { return fs.readFileSync(abs); } catch { return Buffer.alloc(0); } })();
    const sha = oversized ? '' : crypto.createHash('sha256').update(content).digest('hex');
    return { fileId: crypto.createHash('sha256').update(rel, 'utf8').digest('hex').slice(0, 16), relativePath: rel, fileName: path.basename(abs), extension: ext, mime: this.mimeFor(ext), size: sizeStat.size, sha256: sha, parserEligible: ext === '.csv' && !oversized, oversized };
  }
  private allFiles(): LocalFile[] { return this.discoverPaths().map((p) => this.toLocalFile(p)).filter((f): f is LocalFile => !!f); }
  private byId(fileId: string): { file: LocalFile; abs: string } | null {
    const id = str(fileId); if (!id) return null;
    for (const abs of this.discoverPaths()) { const f = this.toLocalFile(abs); if (f && f.fileId === id) return { file: f, abs }; }
    return null;
  }

  // ---- SHA / dedup assessment ----
  private dedup(sha: string): { classification: string; existingRawDocumentId: string | null; existingBySource: string[] } {
    if (!sha) return { classification: 'unreadable', existingRawDocumentId: null, existingBySource: [] };
    const rows = this.db.prepare(`SELECT id, source_id FROM mk_raw_documents WHERE content_sha256 = ?`).all(sha) as Row[];
    if (rows.length === 0) return { classification: 'new_content', existingRawDocumentId: null, existingBySource: [] };
    return { classification: 'exact_duplicate', existingRawDocumentId: String(rows[0].id), existingBySource: rows.map((r) => String(r.source_id)) };
  }

  // ---- source assessment (a supplier fixture is NEVER T0/T1; filename is not authority) ----
  private sourceAssessment(file: LocalFile): { sourceKind: string; proposedTrustTier: string; supplierOnly: boolean; authorityVerified: boolean; scopeVerified: boolean; recommendation: string; blockers: string[]; warnings: string[] } {
    const looksSupplier = /supplier|acceptance|pilot|catalog/i.test(file.fileName);
    const namesOfficial = /official|samsung|gsma/i.test(file.fileName);
    const blockers: string[] = []; const warnings: string[] = [];
    if (namesOfficial) warnings.push('filename_claims_official_but_authority_unverified');   // a name is not authority
    // fixtures are anonymised supplier data -> T2 supplier at best; identity/authority cannot be verified from a file
    const sourceKind = 'supplier'; const proposedTrustTier = 'T2';
    const recommendation = looksSupplier ? 'supplier_candidate_only' : 'unknown_origin';
    if (recommendation === 'unknown_origin') blockers.push('unknown_origin');
    return { sourceKind, proposedTrustTier, supplierOnly: true, authorityVerified: false, scopeVerified: false, recommendation, blockers, warnings };
  }

  // ---- circular evidence: this file is the import origin of an existing legacy value ----
  private circularEvidence(file: LocalFile): { circular: boolean; reason: string; lineageRowIds: string[]; attachmentEligible: boolean; claimEligible: boolean; publishingEligible: boolean } {
    // legacy accessory rows record their origin file in source_ref (e.g. "file:<name> | supplier_sku:..")
    const rows = this.db.prepare(`SELECT id, source_ref FROM mobile_device_accessory_requirements WHERE source_ref LIKE ?`).all(`%${file.fileName}%`) as Row[];
    const lineageRowIds = rows.map((r) => String(r.id));
    const circular = lineageRowIds.length > 0;
    return { circular, reason: circular ? 'file_is_import_origin_of_existing_legacy_rows' : 'no_legacy_lineage_from_this_file', lineageRowIds, attachmentEligible: !circular, claimEligible: !circular, publishingEligible: false };
  }

  // ---- deterministic CSV header parse (no Ollama for structured CSV) ----
  private parseCsvHeaders(abs: string): { headers: string[]; rowCount: number } | null {
    let text: string; try { text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length === 0) return { headers: [], rowCount: 0 };
    return { headers: lines[0].split(',').map((h) => h.trim()), rowCount: Math.max(0, lines.length - 1) };
  }
  private extractionReadiness(file: LocalFile, abs: string): { extractionSupported: boolean; extractor: string; deterministicParserAvailable: boolean; ollamaNeeded: boolean; recognizedColumns: string[]; unknownColumns: string[]; ambiguousColumns: string[]; blockers: string[] } {
    if (file.extension !== '.csv') return { extractionSupported: false, extractor: 'none', deterministicParserAvailable: false, ollamaNeeded: file.extension === '.txt', recognizedColumns: [], unknownColumns: [], ambiguousColumns: [], blockers: ['parser_unsupported'] };
    const parsed = this.parseCsvHeaders(abs);
    if (!parsed) return { extractionSupported: false, extractor: 'none', deterministicParserAvailable: false, ollamaNeeded: false, recognizedColumns: [], unknownColumns: [], ambiguousColumns: [], blockers: ['unreadable'] };
    const recognized: string[] = []; const unknown: string[] = []; const ambiguous: string[] = [];
    for (const h of parsed.headers) {
      const canonical = resolveCanonicalKey(h);
      if (h.toLowerCase() === 'wattage') { ambiguous.push(h); continue; }   // wattage could be charging vs min — ambiguous
      if (canonical && FIELD_CATALOG.has(canonical)) recognized.push(`${h}->${canonical}`); else unknown.push(h);
    }
    return { extractionSupported: true, extractor: 'deterministic_csv', deterministicParserAvailable: true, ollamaNeeded: false, recognizedColumns: recognized, unknownColumns: unknown, ambiguousColumns: ambiguous, blockers: [] };
  }

  // ---- candidate claims PREVIEW (in memory; NEVER inserted) ----
  private candidateClaims(file: LocalFile, abs: string, circular: boolean, tier: string): Array<Row> {
    if (file.extension !== '.csv') return [];
    let text: string; try { text = fs.readFileSync(abs, 'utf8'); } catch { return []; }
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const out: Row[] = [];
    for (let i = 1; i < lines.length && out.length < MAX_PREVIEW_ROWS; i += 1) {
      const cells = lines[i].split(',');
      const cell = (name: string) => { const idx = headers.indexOf(name); return idx >= 0 ? String(cells[idx] ?? '').trim() : ''; };
      // a connector column -> connector_type candidate; a wattage column -> ambiguous min_wattage candidate
      const connector = cell('connector');
      const wattage = cell('wattage');
      if (connector) {
        // validate the connector VALUE against the connector_type enum (a value, not a field-key alias)
        const enumValues = FIELD_CATALOG.get('connector_type')?.validation.enumValues ?? [];
        const norm = connector.toLowerCase().replace(/[\s-]+/g, '_');
        const inEnum = enumValues.includes(norm);
        out.push({ fieldKey: 'connector_type', rawValue: connector, normalizedValue: inEnum ? norm : null, unit: null, semanticGroup: 'connector', publishable: false, candidateOnly: true, circularEvidence: circular, sourceTier: tier, validationResult: inEnum ? 'valid' : 'not_in_enum', blockers: circular ? ['circular_evidence'] : [] });
      }
      if (wattage && /^-?\d+(\.\d+)?$/.test(wattage)) {
        const num = Number(wattage);
        out.push({ fieldKey: 'min_wattage', rawValue: wattage, normalizedValue: num, unit: null, semanticGroup: 'unknown_numeric_requirement', publishable: false, candidateOnly: true, circularEvidence: circular, sourceTier: tier, validationResult: num <= 0 ? 'invalid_negative_or_zero' : 'ambiguous_semantic_meaning', blockers: [circular ? 'circular_evidence' : 'semantic_ambiguity', ...(num <= 0 ? ['invalid_numeric'] : [])] });
      }
    }
    return out;
  }

  // ============================================================ public: list local files (bounded)
  listLocalKnowledgeFiles(): { ok: true; files: Array<LocalFile & { dedup: string; existingRawDocumentId: string | null; sourceTier: string; circular: boolean; decision: ImportDecision }>; total: number; previewOnly: true } {
    const files = this.allFiles().map((f) => {
      const dd = this.dedup(f.sha256); const src = this.sourceAssessment(f); const circ = this.circularEvidence(f);
      const decision = this.decide(f, dd, src, circ, null);
      return { ...f, dedup: dd.classification, existingRawDocumentId: dd.existingRawDocumentId, sourceTier: src.proposedTrustTier, circular: circ.circular, decision };
    });
    return { ok: true, files, total: files.length, previewOnly: true };
  }

  private decide(file: LocalFile, dd: { classification: string; existingRawDocumentId: string | null }, src: { proposedTrustTier: string; recommendation: string }, circ: { circular: boolean }, extraction: { extractionSupported: boolean } | null): ImportDecision {
    if (file.oversized) return 'blocked_parser_unsupported';
    if (!file.parserEligible) return 'blocked_parser_unsupported';
    if (dd.classification === 'exact_duplicate') return dd.existingRawDocumentId ? 'reuse_existing_document' : 'blocked_duplicate';
    if (circ.circular) return 'blocked_circular_evidence';
    if (src.recommendation === 'unknown_origin') return 'blocked_wrong_scope';
    if (src.proposedTrustTier !== 'T0' && src.proposedTrustTier !== 'T1') return 'blocked_insufficient_tier';   // supplier T2 not independent evidence
    if (extraction && !extraction.extractionSupported) return 'blocked_parser_unsupported';
    return 'ready_for_source_registration_only';
  }

  // ============================================================ public: full file assessment + acquisition preview
  previewKnowledgeAcquisition(input: { fileId?: string }): { ok: true; found: boolean; reason?: string; preview: Row | null; previewOnly: true } {
    const hit = this.byId(str(input.fileId) ?? '');
    if (!hit) return { ok: true, found: false, reason: 'file_not_found_in_allowlist', preview: null, previewOnly: true };
    const { file, abs } = hit;
    const dd = this.dedup(file.sha256); const src = this.sourceAssessment(file); const circ = this.circularEvidence(file);
    const extraction = this.extractionReadiness(file, abs);
    const candidateClaims = this.candidateClaims(file, abs, circ.circular, src.proposedTrustTier);
    const decision = this.decide(file, dd, src, circ, extraction);
    const blockers = [...src.blockers, ...(circ.circular ? ['circular_evidence'] : []), ...(dd.classification === 'exact_duplicate' ? ['duplicate_document'] : []), ...extraction.blockers, ...(src.proposedTrustTier === 'T2' ? ['insufficient_tier_for_independent_evidence'] : [])];
    // deterministic previewId (no time / no random / no UI text)
    const previewId = crypto.createHash('sha256').update([file.sha256, 'supplier', file.relativePath, 'evnorm-1', 'extract-16b'].join('|'), 'utf8').digest('hex').slice(0, 32);
    const preview: Row = {
      previewId, file, sourceAssessment: src, shaAssessment: { sha256: file.sha256, size: file.size }, duplicateAssessment: dd,
      circularEvidenceAssessment: circ, targetKind: 'device_model', extractionReadiness: extraction, candidateClaimsPreview: candidateClaims,
      // proposed future writes (NOT executed) — every count is what WOULD happen, gated behind human approval
      proposedAcquisitionJob: dd.classification === 'exact_duplicate' ? null : { sourceId: 'requires_source_approval', targetKind: 'device_model', mode: 'local_file', initialStatus: 'captured', dedupKey: file.sha256 },
      proposedRawDocument: dd.classification === 'exact_duplicate' ? { reuse: true, existingRawDocumentId: dd.existingRawDocumentId } : { immutable: true, contentHash: file.sha256, contentLength: file.size, mime: file.mime, originalFileName: file.fileName },
      expectedWrites: dd.classification === 'exact_duplicate' ? { trustedSources: 0, acquisitionJobs: 0, rawDocuments: 0, claims: 0, provenance: 0 } : { trustedSources: 0, acquisitionJobs: 1, rawDocuments: 1, claims: 0, provenance: 0 },
      expectedAuditEvents: dd.classification === 'exact_duplicate' ? [] : ['job_created', 'document_captured'],
      decision, blockers, warnings: src.warnings, approvalRequired: true, previewOnly: true,
    };
    return { ok: true, found: true, preview, previewOnly: true };
  }

  // ============================================================ public: evidence-request ↔ file matching (read-only)
  getEvidenceRequestFileMatches(): { ok: true; matches: Array<Row>; previewOnly: true } {
    const files = this.allFiles();
    const requests = this.db.prepare(`SELECT id, profile_id pid, field_key fk, semantic_group sg, requested_source_tier tier, legacy_row_ids_json ids, status FROM mk_evidence_requests WHERE status IN ('draft','requested','source_attached','document_ingested','extraction_ready','claim_created','under_review','deferred')`).all() as Row[];
    const matches = requests.map((r) => {
      const legacyRowIds: string[] = JSON.parse(String(r.ids));
      // each legacy row's origin file
      const originFiles = new Set(legacyRowIds.map((id) => { const row = this.db.prepare(`SELECT source_ref sr FROM mobile_device_accessory_requirements WHERE id=?`).get(id) as Row | undefined; const m = String(row?.sr ?? '').match(/file:\s*([^|]+)/i); return m ? m[1].trim().toLowerCase() : null; }).filter(Boolean) as string[]);
      const candidateFiles = files.map((f) => {
        const circular = originFiles.has(f.fileName.toLowerCase());
        const tierSatisfied = (String(r.tier) === 'T2') || (String(r.tier) === 'T1' && ['T0', 'T1'].includes(this.sourceAssessment(f).proposedTrustTier)) || (String(r.tier) === 'T0' && this.sourceAssessment(f).proposedTrustTier === 'T0');
        const recommendation = circular ? 'circular_evidence' : !tierSatisfied ? 'insufficient_tier' : 'independent_candidate_needs_review';
        return { fileId: f.fileId, fileName: f.fileName, circular, tierSatisfied, independentEvidence: !circular, recommendation };
      });
      const anyIndependent = candidateFiles.some((c) => c.independentEvidence && c.tierSatisfied);
      return { requestId: String(r.id), requestedTier: String(r.tier), semanticGroup: String(r.sg), fieldKey: String(r.fk), legacyRowIds, candidateFiles, sourceTierSatisfied: candidateFiles.some((c) => c.tierSatisfied), independentEvidence: anyIndependent, recommendation: anyIndependent ? 'candidate_available_needs_review' : 'no_independent_candidate_blocked' };
    });
    return { ok: true, matches, previewOnly: true };
  }
}
