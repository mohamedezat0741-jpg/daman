import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCopilotVoiceCommandDraft } from '../voice/copilotVoiceCommandDraft';

// Phase 117M guard: voice command -> intent draft pipeline. A transcript-like string is reviewed locally,
// then classified through the SINGLE intent stub (buildCopilotIntentDraft). Draft-only: no STT, no audio,
// no execution. This guard scans the voice/ subdirectory explicitly (module-wide guards are non-recursive).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-voice-command-intent-draft guard');
}
const ROOT = repoRoot();
const COPILOT = 'app/ui/modules/copilot';
const VOICE = `${COPILOT}/voice`;
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const draftSrc = read(`${VOICE}/copilotVoiceCommandDraft.ts`);
const reviewCard = read(`${COPILOT}/CopilotVoiceCommandReviewCard.tsx`);
const voiceFiles = readdirSync(resolve(ROOT, VOICE)).filter((f) => f.endsWith('.ts'));
const allVoiceCode = voiceFiles.map((f) => stripTsComments(read(`${VOICE}/${f}`))).join('\n');
const reviewCardCode = stripTsComments(reviewCard);

test('voice command draft helper exists and reuses the single intent classifier', () => {
  assert.match(draftSrc, /export function buildCopilotVoiceCommandDraft\(/);
  assert.match(draftSrc, /export interface CopilotVoiceCommandDraft\b/);
  assert.match(draftSrc, /import\s*\{\s*buildCopilotIntentDraft\b/, 'must reuse buildCopilotIntentDraft (single classifier)');
  assert.doesNotMatch(draftSrc, /classifyCopilotIntent\(/, 'must not re-run classification directly (no duplication)');
});

test('voice command statuses + sources exist', () => {
  for (const s of ['transcript_ready', 'reviewed', 'intent_draft_ready', 'blocked']) assert.ok(draftSrc.includes(`'${s}'`), `status missing: ${s}`);
  for (const s of ['local_transcript', 'future_stt']) assert.ok(draftSrc.includes(`'${s}'`), `source missing: ${s}`);
});

test('review card Arabic labels present', () => {
  for (const s of ['مراجعة الأمر الصوتي', 'راجع النص قبل تحويله لأمر', 'تحويل لمسودة أمر', 'مصدر الأمر: نص صوتي محلي', 'مسودة فقط', 'لا يوجد تنفيذ في هذه المرحلة', 'لم يتم استخدام STT', 'لم يتم تسجيل صوت']) {
    assert.ok(reviewCard.includes(s), `label missing: ${s}`);
  }
});

test('transcripts classify through the existing classifier', () => {
  const imp = buildCopilotVoiceCommandDraft('استورد ملف المنتجات', 'a');
  assert.equal(imp.intentDraft.intent, 'product_import');
  assert.equal(imp.status, 'intent_draft_ready');
  assert.equal(imp.source, 'local_transcript');
  assert.equal(imp.reviewed, true);
  const wa = buildCopilotVoiceCommandDraft('ابعتله واتساب', 'b');
  assert.equal(wa.intentDraft.intent, 'whatsapp_draft');
  const unknown = buildCopilotVoiceCommandDraft('ازيك عامل ايه النهارده', 'c');
  assert.equal(unknown.intentDraft.intent, 'unknown');
  assert.equal(unknown.status, 'blocked');
});

test('NO mic / STT / TTS / audio / provider / backend in voice/ + review card', () => {
  const targets = `${allVoiceCode}\n${reviewCardCode}`;
  for (const api of ['navigator.permissions', 'navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'SpeechSynthesisUtterance', 'new Audio(']) {
    assert.equal(targets.includes(api), false, `forbidden audio/mic API present: ${api}`);
  }
  assert.doesNotMatch(targets, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(targets, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(targets, /assistant\.transcribeLocalAudio|createLocalSttEngine|local-stt-engine/);
  assert.doesNotMatch(targets, /useEffect|setInterval|setTimeout/);
});
