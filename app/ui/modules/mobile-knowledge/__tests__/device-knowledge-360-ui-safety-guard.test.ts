import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16E UI guard: the Device Knowledge 360 panel is a READ-ONLY governance-consumption surface. It bridges ONLY
// the five view-only MKI-16E channels, each inside a mutationFn (click-gated, no auto-run effects), and exposes NO
// mutation whatsoever: no approve / publish / retire / invalidate / delete / auto-fix / extract action exists. It
// is Arabic/RTL, carries its 9 read sections as data-section markers, and touches no product/stock/price surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx';
const panel = read(PANEL);
const shell = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeCockpitShell.tsx');

test('A. bridges: ONLY the five read-only MKI-16E channels, each inside a mutationFn, no effects', () => {
  const ALLOWED = new Set([
    'mobileKnowledgeGetDeviceKnowledge360', 'mobileKnowledgeGetFactProvenanceChain', 'mobileKnowledgeGetClaimEvidenceTrace',
    'mobileKnowledgeGetKnowledgeIntegritySummary', 'mobileKnowledgeGetAssistantDeviceFacts',
  ]);
  const calls = panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? [];
  assert.ok(calls.length > 0, 'panel must bridge at least one read channel');
  // every bridge the panel calls must be one of the five view-only MKI-16E channels — nothing else
  for (const c of calls) assert.ok(ALLOWED.has(c.replace('daman().', '')), `unexpected bridge: ${c}`);
  // the four the panel drives directly must be present (integrity arrives bundled inside getDeviceKnowledge360)
  for (const c of ['mobileKnowledgeGetDeviceKnowledge360', 'mobileKnowledgeGetFactProvenanceChain', 'mobileKnowledgeGetClaimEvidenceTrace', 'mobileKnowledgeGetAssistantDeviceFacts']) {
    assert.ok(panel.includes(`daman().${c}`), `expected read channel used: ${c}`);
  }
  assert.ok(!panel.includes('useEffect('), 'zero effects — nothing auto-runs; every read is click-gated');
});

test('B. NO mutation bridge is called and NO mutation payload is ever assembled', () => {
  // no mutation/approve/publish/retire/invalidate/delete/extract bridge is referenced at all
  for (const bad of [
    'mobileKnowledgePublishReviewedClaim', 'mobileKnowledgeSubmitClaimReviewDecision', 'mobileKnowledgeResolveClaimConflict',
    'mobileKnowledgeResolveLegacyDestinationConflict', 'mobileKnowledgeResolveClaimDevice', 'mobileKnowledgeStartDocumentExtraction',
    'mobileKnowledgeDetectClaimConflict', 'mobileKnowledgeCreate', 'mobileKnowledgeUpdate', 'mobileKnowledgeApprove', 'mobileKnowledgeReject', 'mobileKnowledgeDelete',
  ]) {
    assert.ok(!panel.includes(bad), `read panel must not call a mutation bridge: ${bad}`);
  }
  // a read panel sends only identifiers; it must NEVER build a mutation payload. (actorId is NOT checked here — it is
  // a read-only field of audit events the panel DISPLAYS; the server stamps the real actor, the renderer never sends it.)
  for (const key of ['confirm:', 'decision:', 'reasonCode', 'selectedRowIds', 'conflictingRowIds', 'winningClaimId', 'editedValue', 'allowCreate']) {
    assert.ok(!panel.includes(key), `read panel must not assemble a mutation payload field: ${key}`);
  }
});

test('C. the 9 read sections are present as data-section markers', () => {
  for (const s of [
    'device360-root', 'device360-selector', 'device360-identity', 'device360-current-facts', 'device360-lifecycle',
    'device360-claims', 'device360-conflicts', 'device360-integrity', 'device360-assistant-contract',
    'provenance-chain-drawer', 'evidence-trace-drawer',
  ]) {
    assert.ok(panel.includes(`data-section="${s}"`), `missing read section: ${s}`);
  }
});

test('D. integrity is presented read-only (no fix button) and the assistant contract states no fallback', () => {
  assert.ok(panel.includes('قراءة فقط'), 'integrity is labelled read-only');
  assert.ok(panel.includes('لا يُجري أي تصحيح آليّ') || panel.includes('تشخيص فقط'), 'integrity states no auto-fix');
  assert.ok(panel.includes('بلا رجوع احتياطي') || panel.includes('لا رجوع'), 'assistant contract states no fallback');
  assert.ok(panel.includes('contract.source'), 'assistant contract source shown');
});

test('E. no product / stock / price / POS surface', () => {
  assert.doesNotMatch(panel, /\b(price|السعر|المخزون|inventory|cashbox|POS|بيع)\b/i, 'read panel must not reference price/stock/POS');
});

test('F. panel is mounted alone in the shell as a read-only reference surface', () => {
  assert.ok(shell.includes('DeviceKnowledge360Panel'), 'shell mounts the panel');
  assert.ok(shell.includes('device360Open'), 'shell gates the panel behind its own alone-mounted state');
  assert.ok(shell.includes('معرفة الجهاز 360'), 'shell exposes the Arabic entry label');
});

test('G. panel file exists', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'DeviceKnowledge360Panel must exist');
});
