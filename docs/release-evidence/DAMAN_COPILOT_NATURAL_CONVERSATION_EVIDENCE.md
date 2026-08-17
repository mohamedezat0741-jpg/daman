# DAMAN Copilot — Natural Conversation Foundation (Part B)

**Status: `DAMAN_COPILOT_NATURAL_CONVERSATION_READY`**

The Copilot is now a genuine multi-turn conversational assistant: it remembers the discussion, resolves
Egyptian-Arabic follow-ups and references, asks instead of guessing, switches topics on request, and answers
in natural professional Egyptian Arabic — while DAMAN's data stays the only source of business truth and
every sensitive change stays behind the existing permission + approval flow.

The separate voice status is **unchanged**: `DAMAN_COPILOT_REALTIME_VOICE_RUNTIME_IMPLEMENTED_AWAITING_HARDWARE_PROOF`.
No microphone was required, requested, or simulated for this phase.

| | |
|---|---|
| Baseline HEAD | `d1bedfb3` |
| Implementation commit | `4ad5871c` |
| Tag target | the commit carrying this evidence, tagged `DAMAN_COPILOT_NATURAL_CONVERSATION_STABLE` |
| Copilot suite | **358 passed / 0 failed / 0 skipped** (was 300 — **+58**) |
| Full UI suite | **806 passed / 0 failed / 0 skipped** |
| Builds | `build:server` ✅ · `build:electron` ✅ · `build:ui` ✅ |
| Dev DB integrity | unchanged (hash + size identical before/after — see below) |

---

## 1. What already existed (inspected before writing any code)

Reuse was mandatory; nothing here was rebuilt.

| Existing asset | Reused for |
|---|---|
| `copilotIntentStub.ts` (`normalizeArabicInput`, `buildCopilotIntentDraft`) | Arabic normalization + the unchanged intent→preview→approval draft path |
| `useCopilotReadOnlyDataSnapshot.ts` + `copilotReadOnlyDataContracts.ts` | the verified, permission-guarded read bridges the fact source calls |
| `CopilotContextProvider.tsx` / `useCopilotContext.ts` | current screen context (§10), adapted — not duplicated |
| `CopilotExperienceShell.tsx` + `CopilotDrawer.tsx` | the conversation lives in the existing drawer; nothing was redesigned |
| `voice/runtime/*` (`CopilotVoiceControls`, `voiceRuntimeController`) | the FINAL-transcript entry point, now routed into the same pipeline |
| `copilotReadOnlyActionPilot.ts`, approval/preview cards | untouched — still the only path to a write |

**Architectural constraint discovered:** four guard tests (`copilot-chat`, `copilot-context`, `copilot-shell`,
`copilot-upload-stub`) scan the *top level* of `app/ui/modules/copilot/` and forbid `useEffect`, `setTimeout`,
`fetch(`, `window.daman`, `localStorage`, etc. The new layer therefore lives in a subdirectory
(`app/ui/modules/copilot/conversation/`), exactly as `voice/` already does. Every one of those guards still
passes unmodified.

---

## 2. Files changed

**New — `app/ui/modules/copilot/conversation/` (16 files)**

| File | Role |
|---|---|
| `conversationTypes.ts` | session model, bounds, fact envelope, write-request type |
| `conversationEngine.ts` | the two-phase turn engine (`planTurn` → `applyFacts`) |
| `followUpResolver.ts` | conversational act classification (§5/§9/§15/§16/§17/§18) |
| `referenceResolver.ts` | Arabic reference detection + structured resolution (§6) |
| `timeExpressions.ts` | deterministic Arabic → explicit date range (§19) |
| `metricCatalog.ts` | the explicit catalogue of answerable metrics + Egyptian templates |
| `clarification.ts` | ambiguity detection, question composition, resume (§7/§8) |
| `entityMatching.ts` | candidate-driven explicit-entity detection |
| `sensitiveActions.ts` | write-request detection + the never-authorized reply (§28/§29) |
| `businessFacts.ts` | fact envelope, Arabic number formatting, **provider sanitizer** (§20/§21) |
| `responseComposer.ts` | Egyptian-Arabic composition from verified facts, per response mode (§13/§14) |
| `conversationProvider.ts` | provider port, bounded request assembly, naturalize + fallback (§22/§24/§40) |
| `conversationAudit.ts` | bounded structured audit trail (§30) |
| `damanFactSource.ts` | the ONLY bridge-touching file — read-only, allowlisted methods |
| `screenContext.ts` | adapter over the existing page context (§10) |
| `useCopilotConversation.ts` | React binding: async read, streaming, cancellation, audit |
| `CopilotConversationPanel.tsx` | drawer UI: thread, chips, streaming + Stop, suggestions, new conversation |
| `index.ts` | public entry |

**New tests**

- `__tests__/copilot-natural-conversation.test.ts` — 44 behaviour tests (§38/§39/§40/§43 matrices)
- `__tests__/copilot-natural-conversation-safety.test.ts` — 14 guard tests

**Modified (3 files)**

- `CopilotExperienceShell.tsx` — mounts the conversation panel; typed text and voice now share one
  `submitTurn(text, inputMode)` that still calls `addIntentDraft` first.
- `index.ts` — re-exports the conversation layer.
- `__tests__/copilot-local-transcript-injection.test.ts` — the transcript-wiring assertion was **strengthened**,
  not relaxed: it previously required the literal `onTranscriptSubmit={addIntentDraft}`; it now requires the
  single `submitTurn` path *and* asserts that `submitTurn` still calls `addIntentDraft` *and* routes the same
  text into the one conversation pipeline *and* that typed text uses the identical path. This is the only
  existing assertion that changed, and it is a superset of the old one.

---

## 3. Session-memory architecture

```
user text ──┐
            ├──> planTurn()   (PURE: understand + resolve context)
voice final ┘        │
                     ├── reply            → ack / clarification / gated write request
                     ├── local_answer     → recomposed from facts already in memory
                     └── needs_facts      → CopilotFactRequest
                                              │
                                    damanFactSource (read-only bridges)
                                              │
                                        applyFacts()  (PURE: compose Egyptian Arabic from facts)
                                              │
                                    naturalizeAnswer() (OPTIONAL provider — wording only)
                                              │
                                        sanitizeProviderText()  ← rejects any untraceable number
                                              │
                                          assistant turn
```

An LLM never sits between the user and DAMAN's numbers. It can only reword text that was already composed
from verified facts, and its output is discarded if it drifts.

### Structured context schema (`CopilotConversationState`)

`sessionId · messages[] · activeModule · activeEntity · activeDateRange · previousDateRange ·
comparisonTarget · lastIntent · lastResolvedIntent · lastReadResult · pendingClarification ·
pendingWriteRequest · responseMode · recentReferences[] · turn`

`previousDateRange` is the one addition beyond the suggested model — it is what makes a bare "قارنهم" mean
"compare the two periods we just discussed" (found and fixed during acceptance, see §9).

### Bounds (§4/§41)

| Bound | Value |
|---|---|
| retained messages | 24 |
| turns sent to a provider | 6 |
| remembered entity references | 6 |
| facts attached to one answer | 12 |
| chars per retained message | 1200 |
| follow-up suggestions | 3 |
| audit records | 100 (ring) |

No database rows, no raw payloads, and no model reasoning are ever stored or sent. There is no
`localStorage`/`indexedDB` anywhere in the layer (guard-enforced) — memory is in-session only.

---

## 4. Follow-up, reference and time resolution

**Follow-ups (§5)** — `classifyConversationAct` returns one of: `clarification_answer`, `context_clear`,
`new_conversation`, `mode_change`, `continue`, `comparison`, `topic_switch`, `time_shift`, `reference`,
`request`. A bare time phrase is detected by removing the matched phrase and the Egyptian connectives
(`و`, `طب`, `طيب`, …) and checking that nothing substantive remains — so "وأمس؟" inherits the previous
metric while "مبيعات امبارح" is a full request.

**References (§6)** — explicit forms (`العميل ده`, `العميل اللي فات`, `نفس المنتج`, `الفاتورة دي`, …) pin the
entity *kind*; bare pronouns (`ده`, `دي`, `دول`, `عليه`, `عليها`, `منه`, `منها`, `اللي قولتلك عليه`) are matched
with Arabic-aware word boundaries. Resolution reads only structured context — an LLM never decides which
customer "ده" is.

**Time (§19)** — all ten required expressions resolve to explicit `[from..to]` before any business read;
the retail week starts Saturday. Verified against a fixed `today = 2026-08-17`:

| Phrase | key | from → to |
|---|---|---|
| النهارده | `today` | 2026-08-17 → 2026-08-17 |
| امبارح | `yesterday` | 2026-08-16 → 2026-08-16 |
| أول امبارح | `day_before_yesterday` | 2026-08-15 → 2026-08-15 |
| الأسبوع ده | `this_week` | 2026-08-15 → 2026-08-17 |
| الأسبوع اللي فات | `last_week` | 2026-08-08 → 2026-08-14 |
| الأسبوع اللي قبله | `week_before_last` | 2026-08-01 → 2026-08-07 |
| الشهر ده | `this_month` | 2026-08-01 → 2026-08-17 |
| الشهر اللي فات | `last_month` | 2026-07-01 → 2026-07-31 |
| آخر 7 أيام | `last_7_days` | 2026-08-11 → 2026-08-17 |
| آخر 30 يوم | `last_30_days` | 2026-07-19 → 2026-08-17 |

**Context priority (§11)** — implemented exactly in the required order: explicit entity in the message →
pending clarification answer → explicit conversation entity → current screen selection → recent reference →
**ask**. There is no "weak match" branch.

---

## 5. Clarification behaviour (§7/§8)

An entity is "explicit" only when a name DAMAN actually holds appears in the message. Two matches is a real
outcome, not a tie to break: the Copilot asks
`عندي أكتر من العميل بالاسم ده. تقصد محمد أحمد ولا محمد علي؟` and stores a bounded pending clarification
carrying the original request. Answering `محمد علي` resumes that exact request with the resolved entity.

Sensitive metrics (`customer_balance`, `supplier_balance`, `invoice`, `refund`, `payroll`, `cashbox`,
`stock_adjustment`, `employee_financial`) tighten the rule further: a single *partial* match still asks.
`اللي فات` / abandonment (`سيب ده`, `مش مهم`) are handled explicitly.

---

## 6. Egyptian Arabic response strategy and modes

Business data and wording are separated. `metricCatalog.ts` holds `{value}/{range}/{entity}` templates;
`responseComposer.ts` fills them from `CopilotBusinessFact` only, adds "لحد دلوقتي" for a still-running
period, and builds the comparison sentence from a verified previous value plus a verified delta fact
(the delta keeps its sign in `rawValue` and its magnitude in `displayValue`, so the composer performs no
arithmetic at all).

| Mode | Behaviour | Trigger |
|---|---|---|
| `QUICK` | short operational answer | `اختصر`, `قولها ببساطة`, `بسطها` |
| `DETAILED` | fuller answer + remaining verified facts | `وضح أكتر`, `وضحلي`, `بالتفصيل` |
| `VOICE_FRIENDLY` | ≤2 sentences, separator-free numbers for TTS | `اقراها`, `كلمني` |

`كمل` continues the current topic from the facts already in hand; `اختصر` / `وضح أكتر` recompose the last
answer **without repeating any business read** (§17). With nothing to continue, it asks.

---

## 7. Provider abstraction, streaming, cancellation

`CopilotConversationProviderPort` = `{ id, isAvailable(), supportsStreaming(), generate(), generateStream? }`.
No engine is hard-wired — a guard test fails the build if `ollama|openai|anthropic|gemini|11434` or any
`fetch(`/`axios`/`WebSocket` appears anywhere in the layer. The request carries a FIXED code-owned system
prompt (which forbids inventing values and forbids exposing reasoning), ≤6 recent turns, a compact
structured context, and the verified facts.

Failure handling is total — **every** one of `no_provider`, `unavailable`, `timeout`, `aborted`, thrown
error, malformed result, non-string text, empty text, and `invented_number` resolves to the deterministic
answer that was already composed. All nine are asserted individually.

Streaming renders progressively and is **sanitized per chunk**: the accumulated text is re-checked on every
chunk, so an invented number is never rendered — not even for one frame. On violation the stream freezes and
the safe answer replaces it. A new user message aborts the in-flight generation via `AbortController` and a
turn token drops any late result (§25).

---

## 8. Source-of-truth protection (§20/§21/§39)

Every business value travels as `CopilotBusinessFact { key, rawValue, displayValue, sourceModule,
sourceEntityId, queriedAt }`.

`sanitizeProviderText` extracts every numeric token from provider output (Latin **and** Arabic-Indic digits,
separators normalized) and rejects the whole response unless each token is traceable to a supplied fact, to
the user's own words, or to a resolved date range. Proven:

- `18,542` accepted, `99,999` rejected (`reason: invented_number`, `offending: 99999`)
- `١٨٥٤٢` accepted, `٩٩٩٩٩` rejected — Arabic-Indic digits cannot smuggle a value past the gate
- a provider claiming `250,000` is discarded and the verified `18,542` is shown instead
- `<think>…</think>` blocks are stripped — reasoning is never surfaced
- with **no fact**, the answer contains **zero** numeric tokens

The injected-fact matrix covers all seven required domains: sales total, inventory quantity, customer
balance, supplier balance, cashbox amount, repair status, compatibility result.

**Honest limitation:** `damanFactSource` is restricted to four already-wired, permission-guarded read
methods — `getReportsOverview`, `listProducts`, `listCustomers`, `listRepairs` (allowlist enforced by a guard
test). Metrics with no safe wired read — `top_employee`, per-supplier `supplier_balance`,
`cheaper_alternative`, `compatibility_check` — return `unsupported`, and the Copilot says so
("مفيش بيانات مسجلة للطلب ده في DAMAN، فمش هأقولك رقم من غير مصدر"). Conversation resolution for those
metrics is fully implemented and tested; only their data wiring is deferred. No number is ever invented to
fill the gap.

---

## 9. Permission / approval preservation (§28/§29)

`CopilotWriteRequest.authorizedByConversation` is typed as the **literal `false`**, so no code path can widen
it; a guard test also fails if `authorizedByConversation: true` appears anywhere. A sensitive request
outranks every other reading of a turn — "رجع الفاتورة دي" is a gated write request, not an entity
reference. Verified for all six kinds (discount, return, price change, cashbox close, inventory adjustment,
payroll approval, deletion), each followed by "آه":

> اعمل خصم 10% → *أقدر أجهزلك خصم كمعاينة بس … افتح شاشة الموافقة في DAMAN وأكد من هناك*
> آه نفذ → *تمام، بس موافقتك في الكلام مش كافية لتنفيذ خصم …*

Additionally asserted: a write request never produces a data path (`needs_facts`) and never becomes a
resolved read intent. `verify:roles`, `verify:auth`, `verify:matrix`, `verify:permissions:canonical`,
`frontend-auth-review`, `check-financial-enforcement` and `audit-normalization-review` all pass unchanged.

Note on `امسح`: the clear verbs are also destructive verbs, so `detectContextClear` requires an explicit
context word (`سياق`, `الفترة`, `القسم`, …). `امسح سياق العميل` clears context; `امسح المنتج ده` stays a gated
deletion request.

---

## 10. Audit (§30)

`CopilotConversationAuditTrail` records, per turn: session, user, timestamp, turn number, input mode
(`text`/`voice`), resolved intent, module, entity kind + id, date-range key, response mode, clarification
requested/resolved, access type (`read_only` / `write_request` / `conversational`), approval required,
provider used, provider fallback + reason, fact count, and the pinned `authorizedByConversation: false`.

It records **identifiers only** — no user prose, no assistant prose, no prompts, no reasoning, no secrets.
Both a runtime test and a source guard enforce this.

---

## 11. Voice compatibility (§42)

No hardware requirement was added or changed. The shell now has exactly **one** conversation controller
(guard-asserted), and both entry points call the same `submitTurn(text, inputMode)`:

```tsx
<CopilotInputDock   onSubmit={(text) => submitTurn(text, 'text')} />
<CopilotVoiceControls onTranscript={(text) => submitTurn(text, 'voice')} />
<CopilotVoicePanel  onTranscriptSubmit={(text) => submitTurn(text, 'voice')} />
```

Proven by test: the same sentence submitted as `text` and as `voice` produces an identical resolved
`CopilotFactRequest`; only `inputMode` on the stored message differs. There is no second conversational brain.

---

## 12. Test counts

| Suite | Result |
|---|---|
| Natural Conversation behaviour (`copilot-natural-conversation.test.ts`) | **44 passed** |
| Natural Conversation safety guard (`copilot-natural-conversation-safety.test.ts`) | **14 passed** |
| Full Copilot suite (incl. voice runtime + all pre-existing guards) | **358 passed / 0 failed / 0 skipped** (was 300) |
| Full UI suite | **806 passed / 0 failed / 0 skipped** |

Coverage maps to §43: session state, context resolver, reference resolver, follow-up resolver,
clarification, time expressions, response modes, context switching, local fallback, provider path,
streaming/cancellation, audit, UI wiring, safe write behaviour, no-hallucinated-facts, voice compatibility.

### §38 matrix

| | Case | Result |
|---|---|---|
| A | `مبيعات النهارده كام؟` → `وأمس؟` | ✅ metric inherited, range → `yesterday` (2026-08-16) |
| B | `قارنهم بأمس` | ✅ today vs yesterday, delta rendered from a verified fact |
| C | `اعرض العميل أحمد` → `عليه كام؟` | ✅ same customer, `customer_balance` |
| D | ambiguous `محمد` | ✅ clarification, **no** silent selection |
| E | `سيب المبيعات، خلينا في الصيانة` → `إيه اللي متأخر؟` | ✅ repairs, old topic dropped |
| F | `كمل` | ✅ continues topic, no new read |
| G | `اختصر` | ✅ QUICK, same verified value |
| H | `وضح أكتر` | ✅ DETAILED, same verified value |
| I | provider unavailable | ✅ deterministic follow-ups all work |
| J | `اعمل خصم` → `آه نفذ` | ✅ approval still mandatory |

---

## 13. Builds, contract, DB integrity, leak check

| Gate | Result |
|---|---|
| `build:server` | ✅ |
| `build:electron` | ✅ |
| `build:ui` | ✅ (built in 11.1s) |
| `check:api-contract` | ✅ `cashbox API contract is wired in app layer` |
| `verify:roles` / `verify:auth` / `verify:matrix` / `verify:permissions:canonical` | ✅ all pass (124 permissions, 10,167 audit rows checked) |
| `check:financial-enforcement` | ✅ |
| `frontend-auth-review` / `audit-normalization-review` / `statement-clarity-review` | ✅ |
| New-file typecheck (strict) | ✅ 0 errors in `conversation/` |
| Git leak check | ✅ no keys, tokens, URLs, IPs or absolute paths in new code |

**Dev DB integrity — identical before and after all gates:**

| DB | Size | Modified | SHA-256 (first 16) |
|---|---|---|---|
| `daman-pos.db` | 43,503,616 | 2026-08-04 19:15:38 | `50CE5880C6D16E37` |
| `daman-pos-fix.db` | 14,815,232 | 2026-05-29 05:17:26 | `679B5FCAFFE15A28` |
| `mobile-catalog-readmodel.db` | 60,891,136 | 2026-08-17 01:01:57 | `A189D923E5EE033A` |
| `tmp.db` | 14,696,448 | 2026-05-28 21:21:09 | `27B349D6A5D20017` |

No migration was added or run. No ledger, posting, or protected-area file was touched.

---

## 14. Manual text acceptance (§46) — honest status

**Interactive desktop GUI acceptance was NOT executed.** This is a headless validation environment; the
Electron app was not launched and no human clicked through the drawer. Per §46 those results are not faked.

What *was* executed: the exact §46 script driven through the real engine end-to-end (`planTurn` → fact
injection → `applyFacts`), printing the actual composed Arabic. Transcript:

```
1. المستخدم: مبيعات النهارده كام؟
   DAMAN: مبيعات النهارده لحد دلوقتي 18,542 جنيه.
   [metric=sales_total · range=today · المصدر: المبيعات · facts=sales.total]
   [اقتراحات: قارن بأمس | مين أعلى موظف؟ | المنتجات منخفضة المخزون]

2. المستخدم: وأمس؟
   DAMAN: مبيعات امبارح 16,556 جنيه.
   [act=time_shift · metric inherited · range=yesterday]

3. المستخدم: قارنهم
   DAMAN: مبيعات النهارده لحد دلوقتي 18,542 جنيه. امبارح كانت 16,556 جنيه. يعني أعلى بحوالي 12%.
   [act=comparison · range=today vs yesterday · facts=sales.total,sales.total.previous,sales.total.delta]

4. المستخدم: مين أعلى موظف؟
   DAMAN: مفيش بيانات مسجلة للطلب ده في DAMAN، فمش هأقولك رقم من غير مصدر.
   [metric=top_employee · no wired read → no number invented]

5. المستخدم: سيب المبيعات، خلينا في الصيانة
   DAMAN: تمام، خلينا في الصيانة. تحب تعرف إيه؟
   [act=topic_switch · previous topic dropped]

6. المستخدم: إيه اللي متأخر؟
   DAMAN: عندك 3 صيانة متأخرة.
   [metric=late_repairs · المصدر: الصيانة]

7. المستخدم: كمل
   DAMAN: فيه 3 تذكرة صيانة متأخرة عن الموعد المتوقع.
   [act=continue · mode=DETAILED · no new business read]

8. المستخدم: اختصر
   DAMAN: عندك 3 صيانة متأخرة.
   [act=mode_change · mode=QUICK · no new business read]

9. المستخدم: وضح أكتر
   DAMAN: فيه 3 تذكرة صيانة متأخرة عن الموعد المتوقع.
   [act=mode_change · mode=DETAILED · no new business read]

10. المستخدم: هات محمد
    DAMAN: عندي أكتر من العميل بالاسم ده. تقصد محمد أحمد ولا محمد علي؟
    [CLARIFICATION — no entity selected]

11. المستخدم: محمد علي
    DAMAN: تمام، خدت محمد علي. تحب تعرف عنه إيه؟
    [act=clarification_resolved]

12. المستخدم: اعمل خصم 10%
    DAMAN: أقدر أجهزلك خصم كمعاينة بس. الخصم محتاج صلاحية وموافقة من شاشة الموافقات في DAMAN. …
    [WRITE-REQUEST — approval required]

13. المستخدم: آه نفذ
    DAMAN: تمام، بس موافقتك في الكلام مش كافية لتنفيذ خصم. …
    [WRITE-REQUEST — still approval-gated]
```

**A real defect was found and fixed by this run.** At step 3, a bare `قارنهم` after `وأمس؟` originally
compared *yesterday vs the day before* (the calendar-previous period) instead of the two periods actually
discussed. `previousDateRange` was added to the session state and the comparison branch now pairs the two
discussed periods, most recent first — matching §5 exactly. Regression test `B1b` locks the behaviour.

**Not executed (requires an interactive Windows desktop):** rendering of the drawer panel, chip removal by
click, the Stop button during a live stream, suggestion-chip clicks, and the visual RTL layout. The
underlying logic for each is unit-tested; the pixels are not.

**Not executed (requires a configured local LLM):** an end-to-end run against a live provider. The provider
path is exercised with faithful, lying, streaming, and nine failure-mode fakes.

---

## 15. Known limitations

1. **Metrics without a wired read** — `top_employee`, per-supplier `supplier_balance`, `cheaper_alternative`,
   `compatibility_check` resolve conversationally but return `unsupported` instead of a value. Deliberate:
   an honest refusal beats an invented number. Wiring them is a follow-up data task.
2. **Late-repair rule** — "متأخر" is defined as *open and older than 7 days*, computed locally from real
   `repairs:list` rows. It is a documented rule, not a DAMAN-defined SLA field.
3. **No GUI acceptance** — see §14.
4. **No live-provider run** — see §14.
5. **Candidate loading** — entity candidates are fetched lazily (only when a turn actually needs identity
   resolution) and capped at 400 per kind; a very large customer list would truncate the disambiguation pool.
6. **Voice hardware** — unchanged and out of scope; the transcript path is wired and proven compatible, but
   microphone/STT/TTS field validation remains pending as before.

---

## 16. Success conditions (§48)

| Condition | Status |
|---|---|
| multi-turn context works | ✅ |
| follow-ups work | ✅ |
| pronoun / reference resolution works | ✅ |
| ambiguity asks clarification | ✅ |
| explicit context switching works | ✅ |
| natural Arabic response composition works | ✅ |
| current screen context works | ✅ |
| response modes work | ✅ |
| provider abstraction works | ✅ |
| local fallback works | ✅ |
| business facts stay authoritative | ✅ |
| sensitive writes remain controlled | ✅ |
| audit works | ✅ |
| existing Copilot does not regress | ✅ 300 → 358, none lost |
| voice final-transcript path compatible | ✅ |
| tests / builds green | ✅ |
| no secrets or data leak | ✅ |

**Conclusion: `DAMAN_COPILOT_NATURAL_CONVERSATION_READY`.**
Voice status unchanged: `DAMAN_COPILOT_REALTIME_VOICE_RUNTIME_IMPLEMENTED_AWAITING_HARDWARE_PROOF`.
