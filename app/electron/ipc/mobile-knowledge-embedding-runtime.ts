// MKI-16N — local embedding runtime adapter (electron side, OUTSIDE the mobile-knowledge module which must never
// reach the network). Provides the injected localhost query-embedding + runtime-identity check for the governed
// semantic-retrieval service. Localhost only; read/probe only; no model download/pull; no persistence.

import type { EmbedFn, RuntimeCheck } from '../../server/services/mobile-knowledge/mobile-knowledge-semantic-retrieval.service.js';
import { RETRIEVAL_MODEL, RETRIEVAL_MODEL_DIGEST, RETRIEVAL_DIMENSION } from '../../server/services/mobile-knowledge/mobile-knowledge-semantic-retrieval.service.js';

const OLLAMA = 'http://127.0.0.1:11434';

// verify the local runtime holds the SAME model identity (digest + embedding capability) the corpus was built with;
// on any mismatch the retrieval service degrades to lexical_only. Never downloads or pulls a model.
export const localRuntimeCheck: RuntimeCheck = async () => {
  try {
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 2500);
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: ac.signal }); clearTimeout(to);
    if (!r.ok) return { valid: false, digest: null, dimension: null, reason: 'runtime_unreachable' };
    const j = await r.json() as { models?: Array<{ name?: string; digest?: string; capabilities?: string[] }> };
    const m = (j.models ?? []).find((x) => (x.name ?? '').startsWith(RETRIEVAL_MODEL));
    if (!m) return { valid: false, digest: null, dimension: null, reason: 'model_absent' };
    if (!(m.capabilities ?? []).includes('embedding')) return { valid: false, digest: String(m.digest), dimension: null, reason: 'not_embedding_capable' };
    if (String(m.digest) !== RETRIEVAL_MODEL_DIGEST) return { valid: false, digest: String(m.digest), dimension: null, reason: 'semantic_runtime_identity_mismatch' };
    return { valid: true, digest: String(m.digest), dimension: RETRIEVAL_DIMENSION, reason: 'ok' };
  } catch { return { valid: false, digest: null, dimension: null, reason: 'runtime_unreachable' }; }
};

// generate a query embedding IN MEMORY (never persisted, never logged)
export const localEmbedQuery: EmbedFn = async (text) => {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 15000);
  const r = await fetch(`${OLLAMA}/api/embeddings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: RETRIEVAL_MODEL, prompt: text }), signal: ac.signal });
  clearTimeout(to);
  return ((await r.json()) as { embedding?: number[] }).embedding ?? [];
};
