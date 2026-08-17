import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  copilotDisabledSttAdapter,
  copilotDisabledTtsAdapter,
  getCopilotSttProviderRegistry,
  getCopilotTtsProviderRegistry,
} from '../voice';

// Voice Foundation phase guard: the dedicated voice/ module boundary is the ONLY place voice/audio may live,
// providers are ABSTRACT + DISABLED by default (offline-first), and NO real audio runtime (mic/recorder/
// speech APIs) exists yet. Voice is text-equivalent and never executes a business action. This is the
// replacement safety test for the authorized foundation; shell-purity + disabled-STT/TTS contracts stay.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const VOICE = 'app/ui/modules/copilot/voice';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const voiceFiles = readdirSync(resolve(ROOT, VOICE)).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
const voiceCode = voiceFiles.map((f) => stripComments(readFileSync(resolve(ROOT, VOICE, f), 'utf8'))).join('\n');

test('STT + TTS adapters are DISABLED by default (offline-first)', () => {
  assert.equal(copilotDisabledSttAdapter.getStatus().provider, 'disabled');
  assert.equal(copilotDisabledTtsAdapter.getStatus().provider, 'disabled');
});

test('provider registries exist and are provider-agnostic (abstraction present, not hard-wired)', () => {
  const stt = getCopilotSttProviderRegistry();
  const tts = getCopilotTtsProviderRegistry();
  assert.ok(Array.isArray(stt) && stt.length >= 1, 'STT provider registry must expose candidate providers');
  assert.ok(Array.isArray(tts) && tts.length >= 1, 'TTS provider registry must expose candidate providers');
  assert.ok(stt.every((p) => typeof (p as { id?: unknown }).id === 'string'), 'each STT meta has a provider id');
  assert.ok(tts.every((p) => typeof (p as { id?: unknown }).id === 'string'), 'each TTS meta has a provider id');
  // provider-agnostic: candidates beyond the disabled default exist but are NOT enabled by default
  assert.ok(stt.some((p) => (p as { id: string }).id !== 'disabled'), 'STT registry must list future provider candidates');
  assert.ok(stt.every((p) => (p as { enabledByDefault?: boolean }).enabledByDefault === false), 'no STT provider enabled by default');
});

test('NO real audio runtime APIs exist in the voice module yet (abstractions only this phase)', () => {
  for (const api of ['getUserMedia', 'navigator.mediaDevices', 'MediaRecorder', 'SpeechRecognition',
    'webkitSpeechRecognition', 'speechSynthesis', 'SpeechSynthesisUtterance', 'new Audio(', 'createObjectURL']) {
    assert.equal(voiceCode.includes(api), false, `audio runtime API must not appear yet in voice module: ${api}`);
  }
});

test('voice module executes NO business action (text-equivalent, safety preserved)', () => {
  for (const forbidden of ['window.daman', 'createSale', 'checkout', 'sendMessage', 'addProductMedia',
    'importProductsFromSession', 'adjustLoyalty', 'cashbox']) {
    assert.equal(voiceCode.includes(forbidden), false, `voice module must not execute business action: ${forbidden}`);
  }
});
