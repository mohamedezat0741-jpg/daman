// MKI-16M-R2 operator harness — controlled governed embedding generation into the Dev DB (NOT renderer-callable).
// Dry-run by default (prints the closed execution preview). Pass --execute to perform the ONE approved write of
// three governed embeddings. It re-verifies the live local model identity/digest/dimension before writing, wires the
// real local-Ollama embedder, and refuses anything outside the closed preview allowlist. Never wired to IPC.
//
//   node scripts/run-tsx.mjs scripts/mki16m-r2-generate-embeddings.ts            # dry-run preview
//   node scripts/run-tsx.mjs scripts/mki16m-r2-generate-embeddings.ts --execute  # perform the approved write

import { db as singletonDb } from '../app/server/db/database.js';
import type { SqliteHandle } from '../app/server/services/mobile-knowledge/mobile-knowledge.repository.js';
import { MobileKnowledgeEmbeddingGenerationService, R2_MODEL_ID, R2_MODEL_DIGEST, R2_DIMENSION } from '../app/server/services/mobile-knowledge/mobile-knowledge-embedding-generation.service.js';

const OLLAMA = 'http://127.0.0.1:11434';
const embedFn = async (text: string): Promise<number[]> => {
  const r = await fetch(`${OLLAMA}/api/embeddings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: R2_MODEL_ID, prompt: text }) });
  const j = await r.json() as { embedding?: number[] };
  return j.embedding ?? [];
};

async function liveModelIdentity(): Promise<{ model: string; digest: string; dimension: number }> {
  const t = await (await fetch(`${OLLAMA}/api/tags`)).json() as { models?: Array<{ name?: string; digest?: string; capabilities?: string[] }> };
  const m = (t.models ?? []).find((x) => (x.name ?? '').startsWith(R2_MODEL_ID));
  if (!m || !(m.capabilities ?? []).includes('embedding')) throw new Error('BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED: model absent or not embedding-capable');
  const probe = await embedFn('dimension probe');
  return { model: R2_MODEL_ID, digest: String(m.digest), dimension: probe.length };
}

(async () => {
  const execute = process.argv.includes('--execute');
  const svc = new MobileKnowledgeEmbeddingGenerationService({ db: singletonDb as unknown as SqliteHandle, embedFn });
  const preview = svc.buildExecutionPreview();
  console.log('=== EXECUTION PREVIEW ===');
  console.log(JSON.stringify({ model: preview.model, digest: preview.digest.slice(0, 12), dimension: preview.dimension, entities: preview.entities, excluded: preview.excludedEntities, expectedRowsInserted: preview.expectedRowsInserted, previewFingerprint: preview.previewFingerprint }, null, 2));

  const id = await liveModelIdentity();
  console.log('\n=== LIVE MODEL IDENTITY ===');
  console.log(JSON.stringify({ model: id.model, digestMatches: id.digest === R2_MODEL_DIGEST, dimension: id.dimension, expectedDim: R2_DIMENSION }));
  if (id.digest !== R2_MODEL_DIGEST || id.dimension !== R2_DIMENSION) { console.log('BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED'); return; }

  if (!execute) { console.log('\n[DRY-RUN] pass --execute to perform the approved write of 3 governed embeddings.'); return; }

  console.log('\n=== EXECUTING APPROVED WRITE ===');
  const res = await svc.generateApprovedKnowledgeEmbeddings({
    previewFingerprint: preview.previewFingerprint, approvedEntityIds: preview.entities.map((e) => ({ entityKind: e.entityKind, entityId: e.entityId })),
    model: id.model, modelDigest: id.digest, dimension: id.dimension, actorId: 'operator:mki16m-r2', confirm: true,
  });
  console.log(JSON.stringify(res));
})().catch((e) => console.log('HARNESS_ERROR', (e as Error).message));
