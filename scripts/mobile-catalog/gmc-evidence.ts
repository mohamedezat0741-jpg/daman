// GMC-2A-R2 — evidence row contract (PURE). Every extracted spec MUST carry a full evidence record with deterministic
// hashes; a spec without a source URL + evidence quote is not a valid row (requireEvidence rejects it). Nothing here
// is production-approved: productionDbApproved is hard-false and the confidence state is descriptive, not a fake score.

import crypto from 'node:crypto';
const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

export interface EvidenceRow {
  sourceId: string; evidenceId: string; deviceId: string; variantId: string; fieldKey: string; rawLabel: string;
  rawValue: string; normalizedValue: string | null; unit: string | null; sourceUrl: string; pageRole: string;
  sectionLabel: string; evidenceQuote: string; domLocation: string; sourceRegion: string; identityMatch: boolean;
  unitMatch: boolean; semanticMatch: boolean; sourceContentHash: string; evidenceHash: string; fieldValueHash: string;
  confidenceState: string; productionDbApproved: false;
}

export interface EvidenceInput {
  deviceId: string; variantId: string; fieldKey: string; rawLabel: string; rawValue: string; normalizedValue: string | null;
  unit: string | null; sourceUrl: string; pageRole: string; sectionLabel: string; evidenceQuote: string; domLocation: string;
  sourceRegion: string; identityMatch: boolean; unitMatch: boolean; semanticMatch: boolean; sourceContentHash: string;
  confidenceState: string;
}

// a spec is only a valid evidence row if it is anchored to an official source + a verbatim quote.
export function requireEvidence(input: Pick<EvidenceInput, 'sourceUrl' | 'evidenceQuote' | 'rawValue'>): boolean {
  return !!input.sourceUrl && !!input.evidenceQuote && input.rawValue != null && input.rawValue !== '';
}

export function buildEvidenceRow(input: EvidenceInput): EvidenceRow {
  const sourceId = 'src_' + sha(input.sourceUrl).slice(0, 12);
  const evidenceHash = sha([input.sourceUrl, input.rawLabel, input.rawValue, input.domLocation].join('|'));
  const fieldValueHash = sha([input.deviceId, input.variantId, input.fieldKey, input.normalizedValue ?? input.rawValue, input.unit ?? ''].join('|'));
  const evidenceId = 'ev_' + sha([input.fieldKey, input.rawValue, evidenceHash].join('|')).slice(0, 14);
  return {
    sourceId, evidenceId, deviceId: input.deviceId, variantId: input.variantId, fieldKey: input.fieldKey,
    rawLabel: input.rawLabel, rawValue: input.rawValue, normalizedValue: input.normalizedValue, unit: input.unit,
    sourceUrl: input.sourceUrl, pageRole: input.pageRole, sectionLabel: input.sectionLabel, evidenceQuote: input.evidenceQuote,
    domLocation: input.domLocation, sourceRegion: input.sourceRegion, identityMatch: input.identityMatch,
    unitMatch: input.unitMatch, semanticMatch: input.semanticMatch, sourceContentHash: input.sourceContentHash,
    evidenceHash, fieldValueHash, confidenceState: input.confidenceState, productionDbApproved: false,
  };
}
