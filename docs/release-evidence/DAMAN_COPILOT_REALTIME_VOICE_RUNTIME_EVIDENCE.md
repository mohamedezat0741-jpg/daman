# DAMAN Copilot — Realtime Voice Runtime — Evidence

**Status: `DAMAN_COPILOT_REALTIME_VOICE_RUNTIME_IMPLEMENTED_AWAITING_HARDWARE_PROOF`**

The non-hardware runtime is implemented and automated-verified. Real microphone capture + real Arabic STT/TTS +
packaged mic field smoke remain pending physical hardware (this machine has **no microphone** and **no Arabic speech
engines** — verified below). No stable tag is created; older tags unmoved.

- Baseline HEAD: `6d18b3f1` (`DAMAN_COPILOT_VOICE_FOUNDATION_STABLE`)
- Copilot suite: **300 passed / 0 failed** (was 289 + 11 new voice-runtime state-machine tests).
- Change set: new files only — `app/ui/modules/copilot/voice/runtime/` + `__tests__/voice-runtime.test.ts`.
  **No existing production code modified; `package.json` unchanged → no new native/runtime dependency.**

## Windows audio verification (actual, this machine)
`Get-PnpDevice -Class AudioEndpoint` → output only (HDMI-TV, HD-Audio Speakers, spacedesk virtual); capture filter →
**"no microphone"**. SAPI voices → `David`, `Zira` (**en-US only, no Arabic**). STT recognizers → `en-US` only.
Whisper binary/model → none. ⇒ voice **input** and **Arabic** speech cannot be field-proven here yet.

## IMPLEMENTED AND AUTOMATED-VERIFIED
- **Dedicated runtime boundary** `copilot/voice/runtime/` — audio APIs (getUserMedia/MediaRecorder/speechSynthesis)
  confined to `audioAdapters.ts` only; the pure Copilot shell and the top-level `voice/` abstraction layer stay
  audio-free (existing shell-purity + foundation guards remain green, unchanged).
- **State machine** `voiceRuntimeController.ts` (pure, injectable ports): IDLE/LISTENING/TRANSCRIBING/SPEAKING/
  INTERRUPTED/ERROR + muted; push-to-talk; **barge-in** (activating mic while speaking stops TTS immediately,
  discards queued audio, → LISTENING); Stop (cancels mic+STT+TTS); Mute; Replay (cached text, no regeneration);
  partial-vs-final transcript (**partials never submit**; only the final transcript is committed); cancellation;
  provider fallback (STT/TTS unavailable → text continues); `dispose()` cleanup so no mic stream survives close.
- **VAD** `vad.ts` — end-of-speech from an energy stream, tolerant of Arabic pauses, bounded silence + hard cap.
- **Provider adapters** `audioAdapters.ts` — real browser TTS (`speechSynthesis`, prefers an `ar-*` voice) + real
  mic capture (`getUserMedia`, permission/ device handling, track cleanup) + safe "unavailable" default ports; STT is
  wired unavailable until a local whisper engine is provisioned → Copilot falls back to text.
- **Typed capability/status model** `voiceRuntimeTypes.ts` (state, muted, STT/TTS capability, streaming, arabic
  support, mic availability, partial/final transcript, errorCode) + ports (Mic/Stt/Tts/Vad).
- **Settings** `voiceSettings.ts` — safe defaults: voice disabled, mic not auto-started, hands-free OFF, auto-play
  OFF, push-to-talk ON, **raw-audio retention OFF** (never silently on); no wake word / always-listening.
- **UI** `useCopilotVoiceRuntime.ts` (typed hook; disposes on unmount) + `CopilotVoiceControls.tsx` (Arabic RTL:
  mic button, `جاهز/بسمعك…/بحوّل الكلام لنص…/بيتكلم…`, live transcript, Stop/Mute/Replay, provider indicator,
  friendly Arabic fallback text). No audio APIs / no bridge / no execution in the control — consumes the hook only.
- **Safety (unchanged pipeline):** voice → **final transcript** → existing Copilot intent → permission →
  preview/approval → controlled execution. The runtime never calls a business service (guard-tested).
- **Automated tests** `voice-runtime.test.ts` (11): PTT flow, partial-never-submits, STT/mic-unavailable fallback,
  TTS speak/muted/unavailable, replay, **barge-in stops TTS**, stop+dispose cleanup, cancel discards partial, VAD
  end-of-speech + hard cap, safe settings defaults, **audio confined to audioAdapters.ts**, **no business execution**.

## Gates (executed)
| Gate | Result |
|---|---|
| Full Copilot suite | **300 passed / 0 failed / 0 skipped** (no regression; +11) |
| Voice-runtime state-machine tests (fakes) | 11/11 |
| server / electron typecheck | 0 / 0 errors |
| `check:api-contract` | OK |
| `build:ui` | ✓ |
| Dev DB before/after | integrity ok, 15/15 |
| git leak check | CLEAN (runtime code + test only) |
| Packaging | `package.json` unchanged, **no new native deps** → structure unaffected; full `package:win` re-build + packaged mic smoke = PENDING HARDWARE |

## Part A closure — non-hardware gaps CLOSED (this session)
- **Drawer mount:** `CopilotVoiceControls` mounted inside the existing collapsed/secondary voice `<details>` in
  `CopilotExperienceShell` (voice optional; text Copilot primary; Arabic RTL; no duplicate Copilot UI; no shell-purity
  regression — full suite 300/300).
- **Transcript wiring:** the FINAL transcript is routed through `addIntentDraft` — the **exact same submit path as
  typed `CopilotInputDock` text**. No separate intent/execution path; partials never submit (verified).
- **package:win (built, hardware not required):** `electron-builder 24.13.3` produced —

  | Artifact | Size (bytes) | SHA-256 |
  |---|---|---|
  | `DAMAN POS Setup 0.1.0.exe` (NSIS installer) | 102,333,612 | `6b3bf058ee962e0f0867494aa65779c969e454d64743b20236431b63652f9d97` |
  | `DAMAN POS 0.1.0.exe` (portable) | 102,105,917 | `ee4539e031a9e63b04cc62f9fded56b65d43f0ab7bdec2e708ef3dbbc36ce6b2` |

  Packaged resources verified: `resources/app.asar` + bundled `resources/mobile-catalog-readmodel.db`; no `J:\` dev
  absolute path found in the asar; `release/` remains gitignored. (Non-fatal hygiene note: electron-builder warns
  `author` is missing in package.json.) The packaged-app **microphone field smoke** remains hardware-pending below.

## PENDING HARDWARE PROOF (cannot be executed/observed on this machine)
- Real microphone capture from a physical device (no mic present).
- Real Arabic speech recognition from a physical mic (no Arabic STT / no whisper model).
- Real Arabic TTS audio output (no Arabic SAPI voice; browser voice availability unverified by ear).
- Real VAD behaviour from live audio energy; real barge-in with real playback.
- `npm run package:win` re-build + the §27/§28 packaged-app mic field smoke.

## To complete (hardware session)
Provision a mic + an Arabic TTS voice + a local whisper model (path via settings), implement `localWhisperSttPort`
behind the existing `SttEnginePort` and register it, mount `CopilotVoiceControls` in the drawer routing its final
transcript into the existing chat input, then run the §27/§28 hardware smoke and record installer/portable SHA-256.

**Conclusion:** runtime, adapters, state machine, VAD, settings, UI, safety, and automated tests are implemented and
green; only the physically-gated proofs remain. Status: `..._IMPLEMENTED_AWAITING_HARDWARE_PROOF` — no stable tag.
