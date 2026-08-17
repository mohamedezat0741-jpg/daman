// Mobile Knowledge Intelligence Center — Manual JSON/CSV source adapter (Phase MKI-3 skeleton, priority 1).
// FULLY OFFLINE: it operates only on an in-memory payload the caller already loaded (a parsed JSON array, or CSV
// text). NO network, NO filesystem, NO DB, NO business mutation. It normalizes raw records into
// NormalizedMobileDevice objects for the (future, approval-gated) preview/approve importer. Nothing here writes.

import type { MobileKnowledgeSourceAdapter, MobileSourceSearchHit } from '../mobile-knowledge-source-adapter.js';
import type { NormalizedMobileDevice, NormalizedMobileSource, NormalizedMobileImage } from '../mobile-knowledge.types.js';
import { MOBILE_KNOWLEDGE_DEFAULT_MANUAL_CONFIDENCE } from '../mobile-knowledge.config.js';
import {
  normalizeName, splitOptions, toStringOrNull, toYearOrNull, toBoolOrNull, scoreCompleteness
} from '../mobile-knowledge-normalize.js';

type RawRecord = Record<string, unknown>;

function pick(raw: RawRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (raw[key] != null && String(raw[key]).trim() !== '') return raw[key];
  }
  return null;
}

// Minimal, dependency-free CSV parser (handles quoted fields + commas). In-memory string only.
export function parseCsv(text: string): RawRecord[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((c) => c.trim() !== '')) rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => {
    const rec: RawRecord = {};
    header.forEach((h, idx) => { rec[h] = cells[idx] ?? ''; });
    return rec;
  });
}

export class ManualMobileSourceAdapter implements MobileKnowledgeSourceAdapter {
  readonly sourceName: string;
  readonly isOnline = false;
  private readonly records: RawRecord[];

  constructor(input: { sourceName?: string; json?: unknown[]; csv?: string }) {
    this.sourceName = input.sourceName?.trim() || 'manual-import';
    if (Array.isArray(input.json)) this.records = input.json.filter((r): r is RawRecord => !!r && typeof r === 'object');
    else if (typeof input.csv === 'string') this.records = parseCsv(input.csv);
    else this.records = [];
  }

  searchDevices(query: string): MobileSourceSearchHit[] {
    const q = normalizeName(query);
    return this.records
      .map((raw, index) => ({ raw, index }))
      .filter(({ raw }) => {
        const hay = normalizeName(`${pick(raw, 'brand', 'Brand', 'العلامة') ?? ''} ${pick(raw, 'model', 'Model', 'الموديل') ?? ''}`);
        return q === '' || hay.includes(q);
      })
      .map(({ raw, index }) => ({
        sourceId: String(index),
        brand: String(pick(raw, 'brand', 'Brand', 'العلامة') ?? ''),
        model: String(pick(raw, 'model', 'Model', 'الموديل') ?? ''),
        hintYear: toYearOrNull(pick(raw, 'release_year', 'year', 'releaseYear')),
        sourceName: this.sourceName,
      }));
  }

  fetchDeviceDetails(sourceIdOrRaw: unknown): unknown {
    if (sourceIdOrRaw && typeof sourceIdOrRaw === 'object') return sourceIdOrRaw;
    const idx = Number(sourceIdOrRaw);
    return Number.isInteger(idx) ? this.records[idx] ?? null : null;
  }

  normalizeDevice(raw: unknown): NormalizedMobileDevice {
    const rec = (raw && typeof raw === 'object' ? raw : {}) as RawRecord;
    const brand = String(pick(rec, 'brand', 'Brand', 'العلامة') ?? '').trim();
    const model = String(pick(rec, 'model', 'Model', 'الموديل') ?? '').trim();
    const sources: NormalizedMobileSource[] = [{
      sourceName: this.sourceName,
      sourceUrl: toStringOrNull(pick(rec, 'source_url', 'sourceUrl')),
      sourceType: typeof (rec as RawRecord).csv === 'string' ? 'csv' : 'json',
      fetchedAt: toStringOrNull(pick(rec, 'fetched_at', 'fetchedAt')),
      confidenceScore: MOBILE_KNOWLEDGE_DEFAULT_MANUAL_CONFIDENCE,
      notes: toStringOrNull(pick(rec, 'notes', 'source_notes')),
    }];
    const images: NormalizedMobileImage[] = [];
    const imageUrl = toStringOrNull(pick(rec, 'image_url', 'imageUrl', 'image'));
    if (imageUrl) {
      images.push({
        imageUrl, localPath: null, imageType: 'source', color: null,
        sourceName: this.sourceName, sourceUrl: toStringOrNull(pick(rec, 'source_url', 'sourceUrl')),
        licenseStatus: 'unknown',
      });
    }

    const device: NormalizedMobileDevice = {
      brand, model,
      normalizedBrand: normalizeName(brand),
      normalizedModel: normalizeName(model),
      aliases: splitOptions(pick(rec, 'aliases', 'alias')),
      series: toStringOrNull(pick(rec, 'series', 'family')),
      deviceType: 'phone',
      releaseYear: toYearOrNull(pick(rec, 'release_year', 'year', 'releaseYear')),
      releaseDateText: toStringOrNull(pick(rec, 'release_date', 'releaseDate')),
      os: toStringOrNull(pick(rec, 'os', 'operating_system')),
      chipset: toStringOrNull(pick(rec, 'chipset', 'soc')),
      cpu: toStringOrNull(pick(rec, 'cpu', 'processor')),
      gpu: toStringOrNull(pick(rec, 'gpu')),
      ramOptions: splitOptions(pick(rec, 'ram', 'ram_options', 'ramOptions')),
      storageOptions: splitOptions(pick(rec, 'storage', 'storage_options', 'storageOptions')),
      display: {
        type: toStringOrNull(pick(rec, 'display_type', 'displayType')),
        size: toStringOrNull(pick(rec, 'display_size', 'displaySize', 'screen_size')),
        resolution: toStringOrNull(pick(rec, 'display_resolution', 'resolution')),
        refreshRate: toStringOrNull(pick(rec, 'display_refresh_rate', 'refresh_rate')),
      },
      battery: {
        capacity: toStringOrNull(pick(rec, 'battery', 'battery_capacity')),
        chargingWatts: toStringOrNull(pick(rec, 'charging', 'charging_watts')),
      },
      cameras: {
        rearSummary: toStringOrNull(pick(rec, 'rear_camera', 'camera', 'rear_camera_summary')),
        frontSummary: toStringOrNull(pick(rec, 'front_camera', 'selfie', 'front_camera_summary')),
      },
      network: {
        summary: toStringOrNull(pick(rec, 'network', 'network_summary')),
        sim: toStringOrNull(pick(rec, 'sim', 'sim_summary')),
        nfcAvailable: toBoolOrNull(pick(rec, 'nfc')),
        fingerprintType: toStringOrNull(pick(rec, 'fingerprint', 'fingerprint_type')),
        waterResistance: toStringOrNull(pick(rec, 'water_resistance', 'ip_rating')),
      },
      colors: splitOptions(pick(rec, 'colors', 'color')),
      strengths: splitOptions(pick(rec, 'strengths', 'pros')),
      weaknesses: splitOptions(pick(rec, 'weaknesses', 'cons')),
      useCases: splitOptions(pick(rec, 'use_cases', 'useCases')),
      rawSpecs: rec,
      images,
      sources,
      confidenceScore: 0,
    };
    device.confidenceScore = this.confidenceScore(device);
    return device;
  }

  confidenceScore(raw: unknown): number {
    const d = raw as Partial<NormalizedMobileDevice>;
    const checks = [
      d.brand, d.model, d.os, d.chipset,
      d.display?.size, d.battery?.capacity, d.cameras?.rearSummary,
      d.ramOptions?.length, d.storageOptions?.length, d.releaseYear,
    ];
    const present = checks.filter((v) => (typeof v === 'number' ? v > 0 : Boolean(v))).length;
    return scoreCompleteness(present, checks.length, MOBILE_KNOWLEDGE_DEFAULT_MANUAL_CONFIDENCE);
  }

  sourceAttribution(raw: unknown): { sourceName: string; sourceUrl: string | null; sourceType: string } {
    const rec = (raw && typeof raw === 'object' ? raw : {}) as RawRecord;
    return {
      sourceName: this.sourceName,
      sourceUrl: toStringOrNull(pick(rec, 'source_url', 'sourceUrl')),
      sourceType: 'manual',
    };
  }
}
