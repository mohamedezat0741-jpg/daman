// Mobile Knowledge Intelligence Center — shared types (Phase MKI-3 skeleton).
// PURE TYPES ONLY. No runtime, no DB, no network, no IPC. These describe the in-memory shape a source adapter
// produces (normalizeDevice output). Persistence into the (reuse+extend) device registry + mobile_device_*
// tables is a LATER, approval-gated phase (MKI-2 migration + MKI-4 importer) — nothing here writes anything.

export type MobileDeviceType = 'phone' | 'tablet' | 'watch' | 'accessory' | 'unknown';
export type MobileImageLicense = 'unknown' | 'allowed' | 'user_uploaded' | 'manual';
export type MobileSourceType = 'website' | 'manual' | 'csv' | 'json' | 'official';

export interface NormalizedMobileImage {
  imageUrl: string | null;
  localPath: string | null;
  imageType: 'front' | 'back' | 'color' | 'render' | 'source';
  color: string | null;
  sourceName: string;
  sourceUrl: string | null;
  licenseStatus: MobileImageLicense;
}

export interface NormalizedMobileSource {
  sourceName: string;
  sourceUrl: string | null;
  sourceType: MobileSourceType;
  fetchedAt: string | null; // ISO timestamp when the source was captured; null for manual/offline imports
  confidenceScore: number; // 0..1
  notes: string | null;
}

// The authoritative in-memory knowledge record. Brand/model/family/aliases map onto the EXISTING device
// registry (device_brands/device_families/device_models/device_aliases) at import time (MKI-4); the rich fields
// below extend it via the future mobile_device_profiles table. NO price fields — pricing is out of scope.
export interface NormalizedMobileDevice {
  brand: string;
  model: string;
  normalizedBrand: string;
  normalizedModel: string;
  aliases: string[];
  series: string | null;
  deviceType: MobileDeviceType;
  releaseYear: number | null;
  releaseDateText: string | null;
  os: string | null;
  chipset: string | null;
  cpu: string | null;
  gpu: string | null;
  ramOptions: string[];
  storageOptions: string[];
  display: {
    type: string | null;
    size: string | null;
    resolution: string | null;
    refreshRate: string | null;
  };
  battery: {
    capacity: string | null;
    chargingWatts: string | null;
  };
  cameras: {
    rearSummary: string | null;
    frontSummary: string | null;
  };
  network: {
    summary: string | null;
    sim: string | null;
    nfcAvailable: boolean | null;
    fingerprintType: string | null;
    waterResistance: string | null;
  };
  colors: string[];
  strengths: string[];
  weaknesses: string[];
  useCases: string[];
  rawSpecs: Record<string, unknown>;
  images: NormalizedMobileImage[];
  sources: NormalizedMobileSource[];
  confidenceScore: number; // 0..1, derived from field completeness + source confidence
}

// A preview row: normalized device + non-persisting quality signals for the (future) approve UI.
export interface MobileDevicePreview {
  device: NormalizedMobileDevice;
  missingFields: string[];
  duplicateOf: string | null; // normalizedBrand+model key of a prior row in the same batch, if any
}
