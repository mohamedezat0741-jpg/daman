// Mobile Knowledge Intelligence Center — importer service (Phase MKI-4B).
// Preview -> approve backend, mirroring the products import-session pattern (in-memory session map + TTL,
// analyze is read-only, persistence happens ONLY on explicit approve, inside one transaction). No IPC, no UI,
// no online lookup, no network, no filesystem, no product/stock/price mutation.

import crypto from 'node:crypto';
import { ManualMobileSourceAdapter } from './adapters/manual-source.adapter.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { normalizeName, deviceKey } from './mobile-knowledge-normalize.js';
import type { NormalizedMobileDevice, MobileDevicePreview } from './mobile-knowledge.types.js';

const REQUIRED_FIELDS: Array<[string, (d: NormalizedMobileDevice) => boolean]> = [
  ['os', (d) => Boolean(d.os)],
  ['chipset', (d) => Boolean(d.chipset)],
  ['display_size', (d) => Boolean(d.display.size)],
  ['battery', (d) => Boolean(d.battery.capacity)],
  ['rear_camera', (d) => Boolean(d.cameras.rearSummary)],
  ['ram', (d) => d.ramOptions.length > 0],
  ['storage', (d) => d.storageOptions.length > 0],
  ['release_year', (d) => d.releaseYear != null],
];

interface PreviewSession {
  sessionId: string;
  rows: MobileDevicePreview[];
  expiresAtMs: number;
  consumed: boolean;
}

export interface AnalyzeInput {
  sourceName?: string;
  json?: unknown[];
  csv?: string;
  nowMs?: number; // injectable clock for tests; defaults to Date.now()
}

export interface AnalyzeResult {
  sessionId: string;
  expiresAt: string;
  summary: { total: number; newDevices: number; duplicates: number; withMissingFields: number };
  rows: MobileDevicePreview[];
}

export interface ApproveResult {
  created: number;
  updated: number;
  skippedDuplicates: number;
  reusedModels: number;
  sourceCount: number;
  imageReferenceCount: number;
  actorUserId: string;
}

export class MobileKnowledgeImportService {
  private static readonly SESSION_TTL_MS = 15 * 60 * 1000;
  private readonly sessions = new Map<string, PreviewSession>();

  constructor(private readonly repo: MobileKnowledgeRepository = new MobileKnowledgeRepository()) {}

  private clock(nowMs?: number): number {
    return typeof nowMs === 'number' ? nowMs : Date.now();
  }

  private sweep(nowMs: number): void {
    for (const [id, s] of this.sessions) {
      if (s.consumed || nowMs > s.expiresAtMs) this.sessions.delete(id);
    }
  }

  private missingFields(d: NormalizedMobileDevice): string[] {
    return REQUIRED_FIELDS.filter(([, has]) => !has(d)).map(([name]) => name);
  }

  // READ-ONLY preview. Normalizes the payload, flags duplicates (within the batch AND against the existing
  // device registry / already-imported profiles), lists missing fields, and caches the session. NO DB WRITE.
  analyzeImportSession(input: AnalyzeInput): AnalyzeResult {
    const nowMs = this.clock(input.nowMs);
    this.sweep(nowMs);

    const adapter = new ManualMobileSourceAdapter({ sourceName: input.sourceName, json: input.json, csv: input.csv });
    const hits = adapter.searchDevices('');
    const seenInBatch = new Set<string>();
    const rows: MobileDevicePreview[] = [];

    for (const hit of hits) {
      const device = adapter.normalizeDevice(adapter.fetchDeviceDetails(hit.sourceId));
      const key = deviceKey(device.brand, device.model);
      let duplicateOf: string | null = null;
      if (seenInBatch.has(key)) {
        duplicateOf = key;
      } else {
        seenInBatch.add(key);
        // Existing-registry dedup (READ ONLY): if the brand+model already exist AND already carry a profile,
        // flag this row as a duplicate so approve reuses identity instead of re-persisting.
        const brandId = this.repo.findBrandIdByNormalized(normalizeName(device.brand));
        if (brandId) {
          const modelId = this.repo.findModelIdByBrandNormalized(brandId, normalizeName(device.model));
          if (modelId && this.repo.findProfileIdByModel(modelId)) duplicateOf = `registry:${key}`;
        }
      }
      rows.push({ device, missingFields: this.missingFields(device), duplicateOf });
    }

    const sessionId = crypto.randomUUID();
    const expiresAtMs = nowMs + MobileKnowledgeImportService.SESSION_TTL_MS;
    this.sessions.set(sessionId, { sessionId, rows, expiresAtMs, consumed: false });

    return {
      sessionId,
      expiresAt: new Date(expiresAtMs).toISOString(),
      summary: {
        total: rows.length,
        newDevices: rows.filter((r) => !r.duplicateOf).length,
        duplicates: rows.filter((r) => r.duplicateOf).length,
        withMissingFields: rows.filter((r) => r.missingFields.length > 0).length,
      },
      rows,
    };
  }

  // The ONLY DB-writing method. Requires a known, unexpired, unconsumed session AND an explicit approve flag.
  // Persists every non-duplicate row inside one transaction (all-or-nothing). Existing profiles are skipped
  // (never silently overwritten) unless allowProfileUpdate is explicitly requested.
  approveImportSession(input: { sessionId: string; actorUserId: string; approve: boolean; allowProfileUpdate?: boolean; nowMs?: number }): ApproveResult {
    if (input.approve !== true) throw new Error('approveImportSession requires an explicit approve=true');
    if (!input.actorUserId || !String(input.actorUserId).trim()) throw new Error('approveImportSession requires actorUserId');
    const nowMs = this.clock(input.nowMs);
    const session = this.sessions.get(input.sessionId);
    if (!session) throw new Error('unknown_or_expired_session');
    if (session.consumed) throw new Error('session_consumed');
    if (nowMs > session.expiresAtMs) { this.sessions.delete(input.sessionId); throw new Error('unknown_or_expired_session'); }

    const persistable = session.rows.filter((r) => !r.duplicateOf);
    const skippedDuplicates = session.rows.length - persistable.length;

    const result = this.repo.runInTransaction<ApproveResult>(() => {
      let created = 0, updated = 0, reusedModels = 0, sourceCount = 0, imageReferenceCount = 0;
      for (const row of persistable) {
        const r = this.repo.persistDevice(row.device, { allowProfileUpdate: input.allowProfileUpdate });
        if (r.createdProfile) created += 1;
        if (r.updatedProfile) updated += 1;
        if (r.reusedModel) reusedModels += 1;
        sourceCount += r.sourcesInserted;
        imageReferenceCount += r.imagesInserted;
      }
      return { created, updated, skippedDuplicates, reusedModels, sourceCount, imageReferenceCount, actorUserId: input.actorUserId };
    });

    session.consumed = true;
    this.sessions.delete(input.sessionId);
    return result;
  }

  // Drops a preview session. NO DB mutation.
  rejectImportSession(input: { sessionId: string }): { rejected: boolean } {
    const existed = this.sessions.delete(input.sessionId);
    return { rejected: existed };
  }

  // Test/introspection helper: does a session currently exist? (No DB access.)
  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }
}
