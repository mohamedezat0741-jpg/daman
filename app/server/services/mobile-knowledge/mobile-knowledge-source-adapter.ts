// Mobile Knowledge Intelligence Center — generic source-adapter contract (Phase MKI-3 skeleton).
// Adapters LEARN device knowledge from many sources (manual JSON/CSV first, saved HTML later, optional
// disabled-by-default online adapter last). They ONLY read + normalize into in-memory NormalizedMobileDevice
// objects. They NEVER persist, NEVER mutate business data, and NEVER mass-crawl. Persistence + product linking
// are separate, approval-gated phases.

import type { NormalizedMobileDevice } from './mobile-knowledge.types.js';

export interface MobileSourceSearchHit {
  sourceId: string; // opaque id/url the adapter can later resolve via fetchDeviceDetails
  brand: string;
  model: string;
  hintYear: number | null;
  sourceName: string;
}

export interface MobileKnowledgeSourceAdapter {
  readonly sourceName: string;
  // True only for adapters that reach the network. Offline adapters (manual/CSV/JSON) return false and are the
  // default; online adapters must be gated behind MOBILE_KNOWLEDGE_ONLINE_LOOKUP.
  readonly isOnline: boolean;

  // Find candidate devices for a query. Offline adapters search only the provided in-memory payload.
  searchDevices(query: string): Promise<MobileSourceSearchHit[]> | MobileSourceSearchHit[];

  // Resolve one raw device record (already fetched/provided) — offline adapters take the raw object directly.
  fetchDeviceDetails(sourceIdOrRaw: unknown): Promise<unknown> | unknown;

  // Convert a raw record into the canonical in-memory shape. PURE — no persistence.
  normalizeDevice(raw: unknown): NormalizedMobileDevice;

  // Compute a 0..1 confidence for a raw/normalized record (completeness + source trust).
  confidenceScore(raw: unknown): number;

  // Describe the source for attribution (stored later against mobile_device_sources — not here).
  sourceAttribution(raw: unknown): { sourceName: string; sourceUrl: string | null; sourceType: string };
}
