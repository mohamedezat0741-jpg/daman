// Mobile Knowledge Intelligence Center — READ-ONLY search/query service (Phase MKI-5A).
// Wraps the SELECT-only search repository. It normalizes Arabic/English queries, matches by exact / alias /
// normalized / partial / fuzzy, and shapes explainable results with key specs + image/source REFERENCES. It
// writes nothing, reaches no network, and never touches products/stock/price.

import { MobileKnowledgeSearchRepository, type ModelRow, type ProfileRow, type ImageRefRow, type SourceRefRow } from './mobile-knowledge-search.repository.js';
import { normalizeName, splitOptions } from './mobile-knowledge-normalize.js';

export type MatchType = 'exact' | 'alias' | 'normalized' | 'partial' | 'fuzzy';
const MATCH_RANK: Record<MatchType, number> = { exact: 0, alias: 1, normalized: 2, partial: 3, fuzzy: 4 };

export interface SearchInput { query: string; limit?: number; includeImages?: boolean; includeSources?: boolean; includeSpecs?: boolean }
export interface KeySpecs {
  os: string | null; chipset: string | null; display: string | null; battery: string | null; charging: string | null;
  rearCamera: string | null; frontCamera: string | null; network: string | null; nfc: boolean | null; fingerprint: string | null; waterResistance: string | null;
}
export interface SearchResult {
  deviceModelId: string; mobileProfileId: string | null; brand: string; model: string; family: string | null;
  aliases: string[]; releaseYear: number | null; confidenceScore: number; matchType: MatchType;
  keySpecs?: KeySpecs; imageReferences?: Array<{ imageUrl: string | null; imageType: string; color: string | null; sourceName: string | null; licenseStatus: string }>;
  sourceReferences?: Array<{ sourceName: string; sourceUrl: string | null; sourceType: string; confidenceScore: number; fetchedAt: string | null }>;
  missingData: string[]; explanation: string;
}
export interface DeviceProfile {
  deviceModelId: string; mobileProfileId: string | null; brand: string; model: string; family: string | null;
  aliases: string[]; variants: Array<{ name: string; specs: unknown }>; releaseYear: number | null; deviceType: string | null;
  specs: Record<string, unknown>; strengths: string[]; weaknesses: string[]; useCases: string[]; colors: string[];
  imageReferences: ImageRefRow[]; sourceReferences: SourceRefRow[]; confidenceScore: number; linkedProductsCount: number;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function buildDisplay(p: ProfileRow): string | null {
  const parts = [p.displaySize, p.displayType, p.displayResolution, p.displayRefreshRate].filter(Boolean);
  return parts.length ? parts.join(' • ') : null;
}
function keySpecsOf(p: ProfileRow): KeySpecs {
  return {
    os: p.os, chipset: p.chipset, display: buildDisplay(p), battery: p.batteryCapacity, charging: p.chargingWatts,
    rearCamera: p.rearCameraSummary, frontCamera: p.frontCameraSummary, network: p.networkSummary,
    nfc: p.nfcAvailable == null ? null : p.nfcAvailable === 1, fingerprint: p.fingerprintType, waterResistance: p.waterResistance,
  };
}
function missingOf(p: ProfileRow | null): string[] {
  if (!p) return ['profile'];
  const checks: Array<[string, unknown]> = [
    ['os', p.os], ['chipset', p.chipset], ['display', buildDisplay(p)], ['battery', p.batteryCapacity],
    ['charging', p.chargingWatts], ['rearCamera', p.rearCameraSummary], ['network', p.networkSummary],
  ];
  return checks.filter(([, v]) => !v).map(([k]) => k);
}
function safeParse(json: string): unknown { try { return JSON.parse(json); } catch { return null; } }

export class MobileKnowledgeSearchService {
  constructor(private readonly repo: MobileKnowledgeSearchRepository = new MobileKnowledgeSearchRepository()) {}

  private classify(model: ModelRow, normalizedAliases: string[], nq: string): { matchType: MatchType; explanation: string } | null {
    const brandModel = `${model.brandNormalized} ${model.modelNormalized}`.trim();
    if (model.modelNormalized === nq || brandModel === nq) return { matchType: 'exact', explanation: `exact model match: ${model.brand} ${model.model}` };
    const aliasHit = normalizedAliases.find((a) => a === nq);
    if (aliasHit) return { matchType: 'alias', explanation: `matched by alias "${aliasHit}"` };
    if (normalizedAliases.some((a) => a.includes(nq) || nq.includes(a))) return { matchType: 'alias', explanation: 'matched by a device alias' };
    if (model.brandNormalized === nq) return { matchType: 'normalized', explanation: `matched brand "${model.brand}"` };
    if (model.modelNormalized.includes(nq) || brandModel.includes(nq)) return { matchType: 'partial', explanation: `partial name match: ${model.brand} ${model.model}` };
    const tokens = nq.split(' ').filter(Boolean);
    if (tokens.length && tokens.every((t) => brandModel.includes(t))) return { matchType: 'fuzzy', explanation: 'all query terms present in brand/model' };
    return null;
  }

  searchDevices(input: SearchInput): { results: SearchResult[] } {
    const nq = normalizeName(input.query ?? '');
    if (!nq) return { results: [] };
    const limit = Math.min(Math.max(1, input.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
    const includeSpecs = input.includeSpecs !== false;

    const results: SearchResult[] = [];
    for (const modelId of this.repo.candidateModelIds(nq)) {
      const model = this.repo.getModel(modelId);
      if (!model) continue;
      const normalizedAliases = this.repo.normalizedAliasesFor(modelId);
      const cls = this.classify(model, normalizedAliases, nq);
      if (!cls) continue;
      const profile = this.repo.profileFor(modelId);
      const result: SearchResult = {
        deviceModelId: modelId, mobileProfileId: profile?.id ?? null,
        brand: model.brand, model: model.model, family: model.family,
        aliases: this.repo.aliasesFor(modelId), releaseYear: model.releaseYear,
        confidenceScore: profile?.confidenceScore ?? 0, matchType: cls.matchType,
        missingData: missingOf(profile), explanation: cls.explanation,
      };
      if (includeSpecs && profile) result.keySpecs = keySpecsOf(profile);
      if (input.includeImages && profile) result.imageReferences = this.repo.imagesFor(profile.id).map((im) => ({ imageUrl: im.imageUrl, imageType: im.imageType, color: im.color, sourceName: im.sourceName, licenseStatus: im.licenseStatus }));
      if (input.includeSources && profile) result.sourceReferences = this.repo.sourcesFor(profile.id);
      results.push(result);
    }

    results.sort((a, b) => (MATCH_RANK[a.matchType] - MATCH_RANK[b.matchType]) || (b.confidenceScore - a.confidenceScore) || ((b.releaseYear ?? 0) - (a.releaseYear ?? 0)));
    return { results: results.slice(0, limit) };
  }

  getDeviceProfile(input: { mobileProfileId?: string; deviceModelId?: string }): DeviceProfile | null {
    const model = input.deviceModelId ? this.repo.getModel(input.deviceModelId) : input.mobileProfileId ? this.repo.getModelByProfile(input.mobileProfileId) : null;
    if (!model) return null;
    const profile = this.repo.profileFor(model.modelId);
    const specs: Record<string, unknown> = profile ? {
      deviceType: profile.deviceType, os: profile.os, chipset: profile.chipset, cpu: profile.cpu, gpu: profile.gpu,
      ramOptions: safeParse(profile.ramOptionsJson), storageOptions: safeParse(profile.storageOptionsJson),
      display: buildDisplay(profile), battery: profile.batteryCapacity, charging: profile.chargingWatts,
      rearCamera: profile.rearCameraSummary, frontCamera: profile.frontCameraSummary, network: profile.networkSummary,
      sim: profile.simSummary, nfc: profile.nfcAvailable == null ? null : profile.nfcAvailable === 1,
      fingerprint: profile.fingerprintType, waterResistance: profile.waterResistance,
    } : {};
    return {
      deviceModelId: model.modelId, mobileProfileId: profile?.id ?? null, brand: model.brand, model: model.model, family: model.family,
      aliases: this.repo.aliasesFor(model.modelId),
      variants: this.repo.variantsFor(model.modelId).map((v) => ({ name: v.name, specs: safeParse(v.specsJson) })),
      releaseYear: model.releaseYear, deviceType: profile?.deviceType ?? null, specs,
      strengths: profile ? splitOptions(safeParse(profile.strengthsJson)) : [],
      weaknesses: profile ? splitOptions(safeParse(profile.weaknessesJson)) : [],
      useCases: profile ? splitOptions(safeParse(profile.useCasesJson)) : [],
      colors: profile ? splitOptions(safeParse(profile.colorsJson)) : [],
      imageReferences: profile ? this.repo.imagesFor(profile.id) : [],
      sourceReferences: profile ? this.repo.sourcesFor(profile.id) : [],
      confidenceScore: profile?.confidenceScore ?? 0,
      linkedProductsCount: profile ? this.repo.linkedProductsCount(profile.id) : 0,
    };
  }

  suggestSimilarDevices(input: { deviceModelId?: string; mobileProfileId?: string; limit?: number }): { results: Array<{ deviceModelId: string; brand: string; model: string; family: string | null; reason: string }> } {
    const model = input.deviceModelId ? this.repo.getModel(input.deviceModelId) : input.mobileProfileId ? this.repo.getModelByProfile(input.mobileProfileId) : null;
    if (!model) return { results: [] };
    const limit = Math.min(Math.max(1, input.limit ?? 5), 25);
    const chipset = this.repo.profileFor(model.modelId)?.chipset ?? null;
    const ids = this.repo.similarModelIds(model.modelId, model.brandId, chipset, limit);
    const results = ids.map((id) => this.repo.getModel(id)).filter((m): m is ModelRow => !!m).map((m) => ({
      deviceModelId: m.modelId, brand: m.brand, model: m.model, family: m.family,
      reason: m.brandId === model.brandId ? 'same brand' : 'same chipset',
    }));
    return { results };
  }
}
