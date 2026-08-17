# DAMAN Copilot — Voice Policy Unlock & Provider Foundation — Evidence

**Status: `DAMAN_COPILOT_VOICE_FOUNDATION_READY`**

Bounded prerequisite phase: a product decision **authorizing Voice / STT / TTS for future releases only**, plus
verification of the dedicated voice-module provider foundation. No full voice experience was implemented (no mic UI,
VAD, barge-in, hands-free, real STT/TTS, or conversational redesign). Historical stable tags were **not** moved,
deleted, or retagged — the old `VOICE_NO_MIC` / `STT_DISABLED` tags remain valid for their releases.

- Baseline HEAD: `96d78c88`
- Net code change this phase: **one new safety test** (`voice-foundation-readiness.test.ts`). **No product code
  changed** — the provider abstractions + dedicated module boundary already existed (Phase 117I); duplicating them
  would violate "do not create parallel Copilot systems", so they were verified, not rebuilt.

## Product decision (authorization)
Voice / STT / TTS are hereby authorized for **future** DAMAN Copilot releases, to be built inside the dedicated
`app/ui/modules/copilot/voice/` module only, behind per-provider enablement gates, and always subject to the existing
permission / preview-confirmation / audit / financial-safety boundaries. This authorization does **not** enable any
provider now — everything remains disabled by default.

## Existing foundation (verified, reused — Phase 117I)
Dedicated module `app/ui/modules/copilot/voice/`:
- **Abstractions:** `copilotSttAdapter.types`, `copilotTtsAdapter.types` (provider-agnostic adapter contracts).
- **Disabled default adapters (offline-first):** `copilotDisabledSttAdapter`, `copilotDisabledTtsAdapter` — status
  `provider: 'disabled'`; they never open a microphone or start playback and reject audio in this phase
  (`AUDIO_NOT_ACCEPTED_IN_THIS_PHASE` / `STT_DISABLED` / `TTS_DISABLED`).
- **Provider-agnostic registries + config + recommendations:** `copilotSttProviderRegistry` /
  `copilotTtsProviderRegistry` list candidates `disabled` · `local_whisper` · `browser_web_speech` · `external_api`,
  all `enabledByDefault: false` and (except `disabled`) `availableInThisPhase: false`. `isCopilot*ProviderUsable`
  keeps every real provider blocked until a separately-approved enablement phase.
- **Local voice-command draft:** `copilotVoiceCommandDraft` / `useCopilotVoiceCommandDraft` (text-equivalent draft;
  no execution).

## Safety boundaries (preserved)
- **Shell purity kept:** the pure Copilot shell still contains no audio APIs (existing shell-purity guards unchanged
  and green). Audio lives only in the `voice/` module boundary.
- **STT/TTS remain disabled:** `stt-disabled-contract` guard 7/7 pass; the `assistant.transcribeLocalAudio` IPC
  handler still returns the disabled result.
- **No real audio runtime yet:** the new readiness test asserts the voice module contains none of `getUserMedia`,
  `navigator.mediaDevices`, `MediaRecorder`, `SpeechRecognition`/`webkitSpeechRecognition`, `speechSynthesis`,
  `new Audio(`, `createObjectURL`.
- **Voice is text-equivalent & never executes:** the new readiness test asserts the voice module performs no business
  action (`window.daman`, `createSale`, `checkout`, `sendMessage`, `addProductMedia`, `cashbox`, …). Permissions,
  approval/preview, audit, and financial safety are untouched.
- **Text Copilot unaffected:** providers are unavailable by default; the text Copilot needs no voice provider.

## Replacement safety test added
`app/ui/modules/copilot/__tests__/voice-foundation-readiness.test.ts` (4 tests): disabled-by-default STT+TTS;
provider-agnostic registries with candidates but none enabled by default; no real audio runtime APIs in the module
this phase; no business execution from the voice module.

## Gates (executed)
| Gate | Result |
|---|---|
| Copilot full suite | **289 passed / 0 failed / 0 skipped** (incl. 37 voice/STT/TTS + 4 new readiness) |
| `stt-disabled-contract` (STT stays disabled) | 7/7 pass |
| server typecheck / electron typecheck | 0 / 0 errors |
| `check:api-contract` | OK |
| `build:server` / `build:electron` / `build:ui` | ✓ / ✓ / ✓ |
| Dev DB before/after | integrity ok, 15/15 |
| git leak check | CLEAN (one test file + this evidence committed) |

## Known limitations / next phase
Real STT/TTS enablement (local whisper.cpp / a local TTS voice), microphone UI, VAD, barge-in, hands-free, streaming,
and conversational redesign are explicitly **out of scope here** and require a separate, product-approved enablement
phase plus interactive desktop hardware validation. Historical no-mic/STT-disabled releases remain valid under their
own tags.

**Conclusion: `DAMAN_COPILOT_VOICE_FOUNDATION_READY`** — foundation verified, product-authorized for future releases,
disabled by default, shell purity + safety boundaries intact, all gates green.
