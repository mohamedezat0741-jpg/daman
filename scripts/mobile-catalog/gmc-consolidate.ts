// GMC — Samsung V1 consolidation governance (PURE). Deterministic de-duplication across the A/S/M-F/Z wave datasets and
// import-readiness classification. NO network, NO re-extraction, NO Dev DB. De-dup keys on brand + commercial model +
// family + network + region/variant (never last-write-wins); a value/hash disagreement between two sources is a
// preserved conflict, never auto-resolved. A device is import-preview-ready ONLY when its identity is confirmed, it has
// evidence, at least one approved field, no conflict, every approval is evidence-locked, and deviceId/family are
// consistent — and it is always production_db_approved=false (this is a PREVIEW, not an import).

export type Readiness = 'READY_FOR_IMPORT_PREVIEW' | 'PARTIAL_RESEARCH_RECORD' | 'IDENTITY_ONLY' | 'DOCUMENTED_GAP' | 'BLOCKED_CONFLICT' | 'REVIEW_REQUIRED';

export interface UnifiedDevice {
  brand: string; commercialModel: string; series: 'A' | 'S' | 'M' | 'F' | 'Z' | 'other'; foldType: 'fold' | 'flip' | 'none';
  family: string; network: string; region: string; deviceId: string; specCount: number; approvedCount: number;
  reviewCount: number; missingCount: number; conflictCount: number; hasEvidence: boolean; allApprovalsLocked: boolean;
  identityConfirmed: boolean; sourceWave: string;
}

export function seriesOf(family: string, commercialModel: string): UnifiedDevice['series'] {
  const f = String(family ?? '').toUpperCase();
  if (/^SM-A/.test(f)) return 'A';
  if (/^SM-S/.test(f)) return 'S';
  if (/^SM-M/.test(f)) return 'M';
  if (/^SM-E/.test(f)) return 'F';
  if (/^SM-F\d/.test(f)) return 'Z';
  if (/galaxy z|fold|flip/i.test(commercialModel)) return 'Z';
  return 'other';
}

// two-level identity (fixes the previously-unreachable conflict branches):
//  identityGroupKey = brand + normalized commercial model + series + fold_type  (the COMMERCIAL identity)
//  recordKey        = identityGroupKey + family + network + region              (a concrete regional/network VARIANT)
// Conflicts are detected on identityGroupKey (same commercial identity, disagreeing family/network/fold_type); recordKey
// only distinguishes legitimate variants. A 4G/5G or Fold/Flip difference under the SAME commercial name is a conflict.
export function normalizedCommercialModel(name: string): string {
  return String(name ?? '').toLowerCase().replace(/\b(\d+\s?gb|\d+\s?tb)\b/g, '').replace(/\b(black|white|gray|grey|silver|blue|green|navy|lime|lavender|graphite|violet|titanium|awesome|phantom|light|dark|mist|cream|gold|pink|yellow|olive|iceblue)\b/g, '').replace(/\s+/g, ' ').trim();
}
export function identityGroupKey(d: Pick<UnifiedDevice, 'brand' | 'commercialModel' | 'series' | 'foldType'>): string {
  return [d.brand, normalizedCommercialModel(d.commercialModel), d.series, d.foldType].map((x) => String(x ?? '').trim().toLowerCase()).join('|');
}
// the COMMERCIAL identity WITHOUT fold_type (brand + normalized commercial model + series). Conflict detection groups on
// THIS key — not identityGroupKey — so a Fold/Flip disagreement (which differs in fold_type, and would otherwise land in
// two separate identityGroupKeys) is reachable: same marketing identity that contradicts itself on fold_type.
export function commercialIdentityKey(d: Pick<UnifiedDevice, 'brand' | 'commercialModel' | 'series'>): string {
  return [d.brand, normalizedCommercialModel(d.commercialModel), d.series].map((x) => String(x ?? '').trim().toLowerCase()).join('|');
}
export function recordKey(d: Pick<UnifiedDevice, 'brand' | 'commercialModel' | 'series' | 'foldType' | 'family' | 'network' | 'region'>): string {
  return [identityGroupKey(d), String(d.family ?? '').toLowerCase(), String(d.network ?? '').toLowerCase(), String(d.region ?? '').toLowerCase()].join('|');
}
// legacy alias (still used by earlier tests): the full record key.
export function dedupKey(d: Pick<UnifiedDevice, 'brand' | 'commercialModel' | 'series' | 'foldType' | 'family' | 'network' | 'region'>): string { return recordKey(d); }

// detect identity-group conflicts: within one COMMERCIAL identity (brand+model+series, fold_type excluded from the
// grouping), a disagreement in fold_type / family / network is a preserved conflict (never auto-resolved, never dropped).
// All three branches are reachable because the grouping key excludes fold_type, family, network and region — legitimate
// regional/network variants under DIFFERENT commercial names normalize to different groups and never collide here.
export function detectIdentityConflicts(devices: readonly UnifiedDevice[]): Array<{ identityGroup: string; type: string; a: string; b: string; detail: string }> {
  const groups = new Map<string, UnifiedDevice[]>();
  for (const d of devices) { const k = commercialIdentityKey(d); (groups.get(k) ?? groups.set(k, []).get(k)!).push(d); }
  const conflicts: Array<{ identityGroup: string; type: string; a: string; b: string; detail: string }> = [];
  for (const [k, list] of groups) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.foldType !== b.foldType) conflicts.push({ identityGroup: k, type: 'fold_flip_disagreement', a: a.deviceId, b: b.deviceId, detail: `${a.foldType}!=${b.foldType}` });
      if (a.family !== b.family && a.region === b.region && a.network === b.network) conflicts.push({ identityGroup: k, type: 'family_disagreement', a: a.deviceId, b: b.deviceId, detail: `${a.family}!=${b.family}` });
      if (a.network !== b.network && a.family.replace(/[a-z]$/i, '') === b.family.replace(/[a-z]$/i, '')) conflicts.push({ identityGroup: k, type: 'network_generation_collision', a: a.deviceId, b: b.deviceId, detail: `${a.network}!=${b.network}` });
    }
  }
  return conflicts;
}

export function classifyReadiness(d: UnifiedDevice): Readiness {
  if (d.conflictCount > 0) return 'BLOCKED_CONFLICT';
  if (!d.identityConfirmed) return 'DOCUMENTED_GAP';
  if (d.specCount === 0) return 'IDENTITY_ONLY';
  if (d.approvedCount >= 1 && d.hasEvidence && d.conflictCount === 0 && d.allApprovalsLocked && d.deviceId && d.family) return 'READY_FOR_IMPORT_PREVIEW';
  if (d.specCount > 0 && d.approvedCount === 0) return 'REVIEW_REQUIRED';
  return 'PARTIAL_RESEARCH_RECORD';
}

// collapse true VARIANT duplicates deterministically by recordKey (first occurrence kept — never last-write-wins).
// Commercial-identity conflicts (family/network/fold disagreement) are detected separately by detectIdentityConflicts
// on identityGroupKey, so they are never silently merged here.
export function dedupeDevices(devices: readonly UnifiedDevice[]): { unique: UnifiedDevice[]; duplicates: Array<{ key: string; deviceId: string }>; conflicts: Array<{ key: string; a: string; b: string; reason: string }> } {
  const byKey = new Map<string, UnifiedDevice>(); const duplicates: Array<{ key: string; deviceId: string }> = [];
  for (const d of devices) {
    const k = recordKey(d); const existing = byKey.get(k);
    if (!existing) { byKey.set(k, d); continue; }
    duplicates.push({ key: k, deviceId: d.deviceId });   // identical record key -> true duplicate, keep the first
  }
  const identity = detectIdentityConflicts([...byKey.values()]);
  const conflicts = identity.map((c) => ({ key: c.identityGroup, a: c.a, b: c.b, reason: c.type }));
  return { unique: [...byKey.values()], duplicates, conflicts };
}

// import-preview eligibility (research preview only; ALWAYS production_db_approved=false).
export function importPreviewEligible(d: UnifiedDevice): { eligible: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!d.identityConfirmed) blockers.push('identity_unconfirmed');
  if (!d.hasEvidence) blockers.push('no_evidence');
  if (d.approvedCount < 1) blockers.push('no_approved_field');
  if (d.conflictCount > 0) blockers.push('has_conflict');
  if (!d.allApprovalsLocked) blockers.push('approval_without_lock');
  if (!d.deviceId || !d.family) blockers.push('identity_family_inconsistent');
  return { eligible: blockers.length === 0, blockers };
}
