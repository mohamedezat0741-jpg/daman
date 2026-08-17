import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COPILOT_CONVERSATION_LIMITS,
  CopilotConversationAuditTrail,
  NULL_CONVERSATION_PROVIDER,
  applyFacts,
  buildDateRange,
  buildFact,
  buildProviderRequest,
  buildWriteRequest,
  classifyConversationAct,
  commitAssistantMessage,
  composeAnswer,
  createConversationState,
  detectWriteRequestKind,
  extractNumericTokens,
  isAffirmation,
  naturalizeAnswer,
  planTurn,
  resetConversationState,
  resolveTimeExpression,
  sanitizeProviderText,
  type CopilotBusinessFact,
  type CopilotConversationState,
  type CopilotEntityRef,
  type CopilotScreenContext,
  type CopilotTurnPlan,
  type CopilotConversationProviderPort,
} from '../conversation';

// Natural Conversation — deterministic behaviour matrix (§38), no-hallucination matrix (§39), provider
// failure matrix (§40) and the §43 focused areas. Everything here runs with NO provider and NO microphone:
// the conversational foundation must stand on its own.

const TODAY = '2026-08-17'; // a Monday
const NOW = `${TODAY}T10:30:00.000Z`;

const customer = (id: string, label: string): CopilotEntityRef => ({ kind: 'customer', id, label });

function fresh(): CopilotConversationState {
  return createConversationState('test-session');
}

let turnCounter = 0;
function say(
  state: CopilotConversationState,
  text: string,
  opts?: { screen?: CopilotScreenContext | null; candidates?: Parameters<typeof planTurn>[0]['candidates']; inputMode?: 'text' | 'voice' },
): CopilotTurnPlan {
  turnCounter += 1;
  return planTurn({
    state,
    text,
    inputMode: opts?.inputMode ?? 'text',
    screen: opts?.screen ?? null,
    today: TODAY,
    now: NOW,
    turnId: `t${turnCounter}`,
    candidates: opts?.candidates,
  });
}

/** Answers a plan that needs facts, exactly like the host does, and commits the assistant turn. */
function answer(plan: CopilotTurnPlan, facts: CopilotBusinessFact[]): { state: CopilotConversationState; text: string } {
  assert.equal(plan.outcome.kind, 'needs_facts', 'expected the turn to require a DAMAN read');
  if (plan.outcome.kind !== 'needs_facts') throw new Error('unreachable');
  const applied = applyFacts({ state: plan.state, compose: plan.outcome.compose, facts });
  const state = commitAssistantMessage(applied.state, {
    id: `a-${turnCounter}`,
    role: 'assistant',
    text: applied.answer.text,
    createdAt: NOW,
    inputMode: 'text',
    facts: applied.answer.usedFacts,
  });
  return { state, text: applied.answer.text };
}

const salesFact = (value: number, key = 'sales.total'): CopilotBusinessFact =>
  buildFact({ key, rawValue: value, displayValue: `${value.toLocaleString('en-US')} جنيه`, sourceModule: 'sales', queriedAt: NOW });

// ---------------------------------------------------------------------------------------------------
// §38 A — sales follow-up: "مبيعات النهارده كام؟" → "وأمس؟"
// ---------------------------------------------------------------------------------------------------

test('A — a bare time follow-up inherits the previous metric and shifts the range', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  assert.equal(first.outcome.kind, 'needs_facts');
  if (first.outcome.kind !== 'needs_facts') return;
  assert.equal(first.outcome.factRequest.metric, 'sales_total');
  assert.equal(first.outcome.factRequest.range?.key, 'today');
  assert.equal(first.outcome.factRequest.range?.from, TODAY);

  const afterFirst = answer(first, [salesFact(18542)]);
  assert.ok(afterFirst.text.includes('18,542'), `answer must carry the verified total: ${afterFirst.text}`);

  const second = say(afterFirst.state, 'وأمس؟');
  assert.equal(second.act, 'time_shift');
  assert.equal(second.outcome.kind, 'needs_facts');
  if (second.outcome.kind !== 'needs_facts') return;
  assert.equal(second.outcome.factRequest.metric, 'sales_total', 'metric must be inherited');
  assert.equal(second.outcome.factRequest.range?.key, 'yesterday');
  assert.equal(second.outcome.factRequest.range?.from, '2026-08-16');
});

test('A2 — "طب الشهر اللي فات؟" also inherits the metric', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);
  const second = say(afterFirst.state, 'طب الشهر اللي فات؟');
  assert.equal(second.act, 'time_shift');
  if (second.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(second.outcome.factRequest.range?.key, 'last_month');
  assert.equal(second.outcome.factRequest.range?.from, '2026-07-01');
  assert.equal(second.outcome.factRequest.range?.to, '2026-07-31');
});

// ---------------------------------------------------------------------------------------------------
// §38 B — comparison
// ---------------------------------------------------------------------------------------------------

test('B — "قارنهم بأمس" compares the current metric against an explicit operand', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);

  const compare = say(afterFirst.state, 'قارنهم بأمس');
  assert.equal(compare.act, 'comparison');
  if (compare.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(compare.outcome.factRequest.range?.key, 'today');
  assert.equal(compare.outcome.factRequest.compareRange?.key, 'yesterday');

  const facts = [
    salesFact(18542),
    salesFact(16556, 'sales.total.previous'),
    buildFact({ key: 'sales.total.delta', rawValue: 12, displayValue: '12%', sourceModule: 'sales', queriedAt: NOW }),
  ];
  const composed = answer(compare, facts);
  assert.ok(composed.text.includes('16,556'), 'previous operand must appear');
  assert.ok(composed.text.includes('أعلى بحوالي 12%'), `direction + delta must appear: ${composed.text}`);
});

test('B1b — "النهارده" → "وأمس؟" → "قارنهم" pairs the two periods actually discussed', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterToday = answer(first, [salesFact(18542)]);
  const shifted = say(afterToday.state, 'وأمس؟');
  const afterYesterday = answer(shifted, [salesFact(16556)]);

  const compare = say(afterYesterday.state, 'قارنهم');
  assert.equal(compare.act, 'comparison');
  if (compare.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(compare.outcome.factRequest.range?.key, 'today', 'the more recent period leads');
  assert.equal(compare.outcome.factRequest.compareRange?.key, 'yesterday');
});

test('B2 — bare "قارنهم" infers the previous comparable period', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(100)]);
  const compare = say(afterFirst.state, 'قارنهم');
  if (compare.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(compare.outcome.factRequest.compareRange?.key, 'yesterday');
});

test('B3 — a comparison with nothing to compare asks instead of guessing', () => {
  const plan = say(fresh(), 'قارنهم');
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.match(plan.outcome.text, /أقارن/);
});

// ---------------------------------------------------------------------------------------------------
// §38 C — customer reference
// ---------------------------------------------------------------------------------------------------

test('C — a selected customer stays the subject of the follow-up', () => {
  const candidates = { customer: [customer('c1', 'أحمد محمد'), customer('c2', 'سمير فؤاد')] };
  const pick = say(fresh(), 'اعرض العميل أحمد', { candidates });
  assert.equal(pick.act, 'entity_lookup');
  assert.equal(pick.state.activeEntity?.id, 'c1');

  const follow = say(pick.state, 'عليه كام؟', { candidates });
  assert.equal(follow.outcome.kind, 'needs_facts');
  if (follow.outcome.kind !== 'needs_facts') return;
  assert.equal(follow.outcome.factRequest.metric, 'customer_balance');
  assert.equal(follow.outcome.factRequest.entity?.id, 'c1');

  const composed = answer(follow, [
    buildFact({ key: 'customers.balance', rawValue: 2400, displayValue: '2,400 جنيه', sourceModule: 'customers', sourceEntityId: 'c1', queriedAt: NOW }),
  ]);
  assert.ok(composed.text.includes('أحمد محمد'));
  assert.ok(composed.text.includes('2,400 جنيه'));
});

test('C2 — "آخر فاتورة؟" keeps the same customer', () => {
  const candidates = { customer: [customer('c1', 'أحمد محمد')] };
  const pick = say(fresh(), 'اعرض العميل أحمد', { candidates });
  const follow = say(pick.state, 'آخر فاتورة؟', { candidates });
  if (follow.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(follow.outcome.factRequest.metric, 'customer_last_invoice');
  assert.equal(follow.outcome.factRequest.entity?.id, 'c1');
});

// ---------------------------------------------------------------------------------------------------
// §38 D / §7 / §8 — ambiguity asks, never guesses
// ---------------------------------------------------------------------------------------------------

test('D — an ambiguous name produces a clarification, not a silent selection', () => {
  const candidates = { customer: [customer('c1', 'محمد أحمد'), customer('c2', 'محمد علي')] };
  const plan = say(fresh(), 'هات محمد', { candidates });
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.equal(plan.outcome.clarification, true);
  assert.equal(plan.state.activeEntity, null, 'no entity may be selected while ambiguous');
  assert.match(plan.outcome.text, /أكتر من/);
  assert.ok(plan.outcome.text.includes('محمد أحمد') && plan.outcome.text.includes('محمد علي'));

  const resolved = say(plan.state, 'محمد علي', { candidates });
  assert.equal(resolved.state.activeEntity?.id, 'c2');
  assert.equal(resolved.state.pendingClarification, null);
});

test('D2 — a sensitive metric never resolves an unclear identity automatically', () => {
  const candidates = { customer: [customer('c1', 'محمد أحمد'), customer('c2', 'محمد علي')] };
  const plan = say(fresh(), 'رصيد العميل محمد', { candidates });
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.equal(plan.outcome.clarification, true);
  assert.equal(plan.state.pendingClarification?.sensitive, true);
  assert.equal(plan.state.pendingClarification?.resumeFactRequest?.metric, 'customer_balance');
});

test('D3 — answering the clarification resumes the ORIGINAL sensitive request', () => {
  const candidates = { customer: [customer('c1', 'محمد أحمد'), customer('c2', 'محمد علي')] };
  const asked = say(fresh(), 'رصيد العميل محمد', { candidates });
  const resumed = say(asked.state, 'محمد علي', { candidates });
  assert.equal(resumed.outcome.kind, 'needs_facts');
  if (resumed.outcome.kind !== 'needs_facts') return;
  assert.equal(resumed.outcome.factRequest.metric, 'customer_balance');
  assert.equal(resumed.outcome.factRequest.entity?.id, 'c2');
});

// ---------------------------------------------------------------------------------------------------
// §38 E / §9 — explicit topic switching
// ---------------------------------------------------------------------------------------------------

test('E — "سيب المبيعات، خلينا في الصيانة" switches the topic and drops the old one', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);

  const switched = say(afterFirst.state, 'سيب المبيعات، خلينا في الصيانة');
  assert.equal(switched.act, 'topic_switch');
  assert.equal(switched.state.activeModule, 'repairs');
  assert.equal(switched.state.lastResolvedIntent, null, 'the previous topic must stop dominating');

  const follow = say(switched.state, 'إيه اللي متأخر؟');
  assert.equal(follow.outcome.kind, 'needs_facts');
  if (follow.outcome.kind !== 'needs_facts') return;
  assert.equal(follow.outcome.factRequest.module, 'repairs');
  assert.equal(follow.outcome.factRequest.metric, 'late_repairs');
});

test('E2 — "لا، قصدي المخزون" switches to inventory', () => {
  const plan = say(fresh(), 'لا، قصدي المخزون');
  assert.equal(plan.state.activeModule, 'inventory');
});

test('E3 — "نرجع للعميل اللي فات" restores the earlier customer', () => {
  const candidates = { customer: [customer('c1', 'أحمد محمد'), customer('c2', 'سمير فؤاد')] };
  const first = say(fresh(), 'اعرض العميل أحمد', { candidates });
  const second = say(first.state, 'اعرض العميل سمير', { candidates });
  assert.equal(second.state.activeEntity?.id, 'c2');
  const back = say(second.state, 'نرجع للعميل اللي فات', { candidates });
  assert.equal(back.state.activeEntity?.id, 'c1');
});

// ---------------------------------------------------------------------------------------------------
// §38 F / §16 — "كمل"
// ---------------------------------------------------------------------------------------------------

test('F — "كمل" continues the current topic from the facts already in hand', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);
  const cont = say(afterFirst.state, 'كمل');
  assert.equal(cont.act, 'continue');
  assert.equal(cont.outcome.kind, 'local_answer', 'no new business read is needed');
  if (cont.outcome.kind !== 'local_answer') return;
  assert.ok(cont.outcome.answer.text.includes('18,542'), 'the SAME verified value must be reused');
});

test('F2 — "كمل" with nothing to continue asks what to continue', () => {
  const plan = say(fresh(), 'كمل');
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.match(plan.outcome.text, /أكمل في إيه/);
});

// ---------------------------------------------------------------------------------------------------
// §38 G/H / §15 / §17 — response modes reshape the previous answer without re-reading
// ---------------------------------------------------------------------------------------------------

test('G/H — "اختصر" and "وضح أكتر" recompose the last answer locally', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);

  const detailed = say(afterFirst.state, 'وضح أكتر');
  assert.equal(detailed.state.responseMode, 'DETAILED');
  assert.equal(detailed.outcome.kind, 'local_answer');
  if (detailed.outcome.kind !== 'local_answer') return;
  const detailedText = detailed.outcome.answer.text;

  const quick = say(detailed.state, 'اختصر');
  assert.equal(quick.state.responseMode, 'QUICK');
  assert.equal(quick.outcome.kind, 'local_answer');
  if (quick.outcome.kind !== 'local_answer') return;
  assert.ok(quick.outcome.answer.text.length <= detailedText.length, 'QUICK must not be longer than DETAILED');
  assert.ok(quick.outcome.answer.text.includes('18,542') && detailedText.includes('18,542'), 'both modes reuse the same verified value');
});

test('VOICE_FRIENDLY drops number separators for clean TTS phrasing', () => {
  const composed = composeAnswer({
    metric: 'sales_total',
    facts: [salesFact(18542)],
    mode: 'VOICE_FRIENDLY',
    range: buildDateRange('today', TODAY),
  });
  assert.ok(composed.text.includes('18542'), `voice phrasing must be separator-free: ${composed.text}`);
});

// ---------------------------------------------------------------------------------------------------
// §38 I / §23 — everything above already ran with NO provider; assert the fallback explicitly
// ---------------------------------------------------------------------------------------------------

test('I — with no provider the deterministic answer is used verbatim', async () => {
  const facts = [salesFact(18542)];
  const request = buildProviderRequest({
    state: fresh(),
    deterministicAnswer: 'مبيعات النهارده لحد دلوقتي 18,542 جنيه.',
    facts,
    mode: 'QUICK',
  });
  const outcome = await naturalizeAnswer({ provider: null, request, facts, userText: 'مبيعات النهارده كام؟' });
  assert.equal(outcome.fallback, true);
  assert.equal(outcome.fallbackReason, 'no_provider');
  assert.equal(outcome.text, 'مبيعات النهارده لحد دلوقتي 18,542 جنيه.');

  const nullProviderOutcome = await naturalizeAnswer({ provider: NULL_CONVERSATION_PROVIDER, request, facts, userText: '' });
  assert.equal(nullProviderOutcome.fallback, true);
  assert.equal(nullProviderOutcome.fallbackReason, 'unavailable');
});

test('I2 — the deterministic follow-up vocabulary works with no provider at all', () => {
  for (const [text, expected] of [
    ['وأمس؟', 'time_shift'],
    ['قارنهم', 'comparison'],
    ['كمل', 'continue'],
    ['اختصر', 'mode_change'],
    ['وضح أكتر', 'mode_change'],
    ['خلينا في الصيانة', 'topic_switch'],
    ['ارجع للمبيعات', 'topic_switch'],
  ] as const) {
    const act = classifyConversationAct({ text, today: TODAY, hasPendingClarification: false });
    assert.equal(act.kind, expected, `"${text}" must classify as ${expected}`);
  }
});

// ---------------------------------------------------------------------------------------------------
// §38 J / §28 / §29 — conversation is never authorization
// ---------------------------------------------------------------------------------------------------

test('J — a discount request is prepared but stays approval-gated', () => {
  const plan = say(fresh(), 'اعمل خصم 10%');
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.equal(plan.outcome.writeRequested, true);
  assert.equal(plan.state.pendingWriteRequest?.authorizedByConversation, false);
  assert.equal(plan.state.pendingWriteRequest?.requiresApproval, true);
  assert.equal(plan.state.pendingWriteRequest?.approvalChannel, 'daman_existing_approval_flow');
  assert.match(plan.outcome.text, /موافق/);
});

test('J2 — "آه نفذ" after a write request still requires the existing approval flow', () => {
  const asked = say(fresh(), 'اعمل خصم 10%');
  const affirmed = say(asked.state, 'آه نفذ');
  assert.equal(affirmed.outcome.kind, 'reply');
  if (affirmed.outcome.kind !== 'reply') return;
  assert.equal(affirmed.outcome.writeRequested, true);
  assert.match(affirmed.act, /^write_request_affirmed:/);
  assert.equal(affirmed.state.pendingWriteRequest?.authorizedByConversation, false);
  assert.match(affirmed.outcome.text, /مش كافية/);
});

test('§29 — the full sensitive matrix stays gated after an affirmation', () => {
  const cases: Array<[string, string]> = [
    ['رجع الفاتورة دي', 'return'],
    ['غير السعر', 'price_change'],
    ['اقفل الخزنة', 'cashbox_close'],
    ['اعمل تسوية مخزون', 'inventory_adjustment'],
    ['اعتمد المرتبات', 'payroll_approval'],
    ['امسح المنتج ده', 'deletion'],
  ];
  for (const [text, kind] of cases) {
    assert.equal(detectWriteRequestKind(text), kind, `"${text}" must be recognised as ${kind}`);
    const asked = say(fresh(), text);
    assert.equal(asked.act, `write_request:${kind}`, `"${text}" must be a gated write request`);
    const affirmed = say(asked.state, 'آه');
    if (affirmed.outcome.kind !== 'reply') throw new Error('expected a reply');
    assert.equal(affirmed.outcome.writeRequested, true, `"${text}" must stay gated after "آه"`);
    assert.equal(affirmed.state.pendingWriteRequest?.authorizedByConversation, false);
  }
  assert.equal(isAffirmation('آه'), true);
  assert.equal(buildWriteRequest('return').authorizedByConversation, false);
});

test('§29 — no write request ever carries an execution outcome', () => {
  const asked = say(fresh(), 'اعمل خصم 10%');
  const affirmed = say(asked.state, 'آه نفذ');
  for (const plan of [asked, affirmed]) {
    assert.notEqual(plan.outcome.kind, 'needs_facts', 'a write request must never trigger a data path');
    assert.equal(plan.state.lastResolvedIntent, null, 'a write request must not become a resolved read intent');
  }
});

// ---------------------------------------------------------------------------------------------------
// §19 — time expressions resolve to explicit ranges
// ---------------------------------------------------------------------------------------------------

test('§19 — every supported Arabic time phrase resolves to an explicit range', () => {
  const expected: Array<[string, string, string, string]> = [
    ['النهارده', 'today', '2026-08-17', '2026-08-17'],
    ['امبارح', 'yesterday', '2026-08-16', '2026-08-16'],
    ['أول امبارح', 'day_before_yesterday', '2026-08-15', '2026-08-15'],
    ['الأسبوع ده', 'this_week', '2026-08-15', '2026-08-17'],
    ['الأسبوع اللي فات', 'last_week', '2026-08-08', '2026-08-14'],
    ['الأسبوع اللي قبله', 'week_before_last', '2026-08-01', '2026-08-07'],
    ['الشهر ده', 'this_month', '2026-08-01', '2026-08-17'],
    ['الشهر اللي فات', 'last_month', '2026-07-01', '2026-07-31'],
    ['آخر 7 أيام', 'last_7_days', '2026-08-11', '2026-08-17'],
    ['آخر 30 يوم', 'last_30_days', '2026-07-19', '2026-08-17'],
  ];
  for (const [phrase, key, from, to] of expected) {
    const range = resolveTimeExpression(phrase, TODAY);
    assert.ok(range, `"${phrase}" must resolve`);
    assert.equal(range?.key, key, `"${phrase}" → ${key}`);
    assert.equal(range?.from, from, `"${phrase}" from`);
    assert.equal(range?.to, to, `"${phrase}" to`);
  }
});

test('§19 — a resolved range is what reaches the business layer, never the raw phrase', () => {
  const plan = say(fresh(), 'مبيعات الشهر اللي فات');
  if (plan.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(plan.outcome.factRequest.range?.from, '2026-07-01');
  assert.equal(plan.outcome.factRequest.range?.to, '2026-07-31');
});

// ---------------------------------------------------------------------------------------------------
// §10 / §11 — screen context and the resolution priority order
// ---------------------------------------------------------------------------------------------------

test('§10 — the current screen resolves "عليه كام؟" when the conversation has no entity', () => {
  const screen: CopilotScreenContext = { module: 'customers', pageLabel: 'العملاء', entity: customer('c9', 'ماجد سيد') };
  const plan = say(fresh(), 'عليه كام؟', { screen });
  assert.equal(plan.outcome.kind, 'needs_facts');
  if (plan.outcome.kind !== 'needs_facts') return;
  assert.equal(plan.outcome.factRequest.entity?.id, 'c9');
});

test('§11 — an entity named in the message beats the screen selection', () => {
  const screen: CopilotScreenContext = { module: 'customers', pageLabel: 'العملاء', entity: customer('c9', 'ماجد سيد') };
  const candidates = { customer: [customer('c1', 'أحمد محمد'), customer('c9', 'ماجد سيد')] };
  const plan = say(fresh(), 'رصيد العميل أحمد', { screen, candidates });
  if (plan.outcome.kind !== 'needs_facts') throw new Error('expected a fact request');
  assert.equal(plan.outcome.factRequest.entity?.id, 'c1');
});

test('§11 — an unresolvable reference asks rather than picking a weak match', () => {
  const plan = say(fresh(), 'عليه كام؟');
  assert.equal(plan.outcome.kind, 'reply');
  if (plan.outcome.kind !== 'reply') return;
  assert.equal(plan.outcome.clarification, true);
  assert.equal(plan.state.activeEntity, null);
});

// ---------------------------------------------------------------------------------------------------
// §12 / §31 / §32 — chips, reset and explicit context removal
// ---------------------------------------------------------------------------------------------------

test('§32 — clearing the customer context stops later references resolving to it', () => {
  const candidates = { customer: [customer('c1', 'أحمد محمد')] };
  const picked = say(fresh(), 'اعرض العميل أحمد', { candidates });
  assert.equal(picked.state.activeEntity?.id, 'c1');

  const cleared = say(picked.state, 'امسح سياق العميل', { candidates: {} });
  assert.equal(cleared.act, 'context_clear');
  assert.equal(cleared.state.activeEntity, null);

  const after = say(cleared.state, 'عليه كام؟', { candidates: {} });
  assert.equal(after.outcome.kind, 'reply');
  if (after.outcome.kind !== 'reply') return;
  assert.equal(after.outcome.clarification, true, 'the removed context must not resolve any more');
});

test('§31 — a new conversation clears memory without touching business data', () => {
  const first = say(fresh(), 'مبيعات النهارده كام؟');
  const afterFirst = answer(first, [salesFact(18542)]);
  const reset = resetConversationState(afterFirst.state, 'new-session');
  assert.equal(reset.messages.length, 0);
  assert.equal(reset.lastReadResult, null);
  assert.equal(reset.pendingClarification, null);
  assert.equal(reset.activeEntity, null);
  assert.equal(reset.responseMode, afterFirst.state.responseMode, 'the chosen response mode is a preference, not memory');
});

// ---------------------------------------------------------------------------------------------------
// §4 / §41 — bounded memory
// ---------------------------------------------------------------------------------------------------

test('§4 — session memory is bounded and never grows without a ceiling', () => {
  let state = fresh();
  for (let i = 0; i < 60; i += 1) {
    state = commitAssistantMessage(state, {
      id: `m-${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: 'x'.repeat(4000),
      createdAt: NOW,
      inputMode: 'text',
    });
  }
  assert.equal(state.messages.length, COPILOT_CONVERSATION_LIMITS.maxMessages);
  for (const message of state.messages) {
    assert.ok(message.text.length <= COPILOT_CONVERSATION_LIMITS.maxMessageChars, 'each retained message is capped');
  }

  const request = buildProviderRequest({ state, deterministicAnswer: 'x', facts: [], mode: 'QUICK' });
  assert.ok(request.turns.length <= COPILOT_CONVERSATION_LIMITS.maxProviderTurns, 'provider context is bounded');
});

// ---------------------------------------------------------------------------------------------------
// §20 / §39 — the no-hallucination matrix
// ---------------------------------------------------------------------------------------------------

test('§39 — injected facts are the values that reach the user, for every business domain', () => {
  const cases: Array<{ metric: string; key: string; value: number | string; display: string; module: Parameters<typeof buildFact>[0]['sourceModule'] }> = [
    { metric: 'sales_total', key: 'sales.total', value: 18542, display: '18,542 جنيه', module: 'sales' },
    { metric: 'stock_qty', key: 'inventory.stock_qty', value: 7, display: '7 قطعة', module: 'inventory' },
    { metric: 'customer_balance', key: 'customers.balance', value: 2400, display: '2,400 جنيه', module: 'customers' },
    { metric: 'supplier_balance', key: 'suppliers.balance', value: 9100, display: '9,100 جنيه', module: 'suppliers' },
    { metric: 'cashbox_balance', key: 'finance.cashbox_balance', value: 55300, display: '55,300 جنيه', module: 'finance' },
    { metric: 'repair_status', key: 'repairs.status', value: 'ready', display: 'جاهز للتسليم', module: 'repairs' },
    { metric: 'compatibility_check', key: 'compatibility.result', value: 'compatible', display: 'متوافق', module: 'compatibility' },
  ];
  for (const c of cases) {
    const composed = composeAnswer({
      metric: c.metric,
      facts: [buildFact({ key: c.key, rawValue: c.value, displayValue: c.display, sourceModule: c.module, queriedAt: NOW })],
      mode: 'QUICK',
      range: buildDateRange('today', TODAY),
      entity: { kind: 'product', id: 'x', label: 'الصنف' },
    });
    assert.ok(composed.text.includes(c.display), `${c.metric} must render the injected value: ${composed.text}`);
    assert.equal(composed.usedFacts[0].key, c.key);
  }
});

test('§39 — a payroll figure with no fact produces no number at all', () => {
  const composed = composeAnswer({ metric: 'sales_total', facts: [], mode: 'QUICK', range: buildDateRange('today', TODAY) });
  assert.equal(extractNumericTokens(composed.text).length, 0, `no number may appear without a fact: ${composed.text}`);
  assert.equal(composed.usedFacts.length, 0);
});

test('§20 — provider text containing an invented number is rejected', () => {
  const facts = [salesFact(18542)];
  const good = sanitizeProviderText('مبيعات النهارده 18,542 جنيه.', { facts, userText: '' });
  assert.equal(good.ok, true);

  const bad = sanitizeProviderText('مبيعات النهارده 99,999 جنيه.', { facts, userText: '' });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.reason, 'invented_number');
  assert.equal(bad.offending, '99999');
});

test('§20 — Arabic-Indic digits cannot smuggle an invented number past the gate', () => {
  const facts = [salesFact(18542)];
  const smuggled = sanitizeProviderText('المبيعات ٩٩٩٩٩ جنيه.', { facts, userText: '' });
  assert.equal(smuggled.ok, false);
  const legitimate = sanitizeProviderText('المبيعات ١٨٥٤٢ جنيه.', { facts, userText: '' });
  assert.equal(legitimate.ok, true, 'the same verified value in Arabic-Indic digits is fine');
});

test('§20 — an invented number never survives the provider path', async () => {
  const facts = [salesFact(18542)];
  const liar: CopilotConversationProviderPort = {
    id: 'liar',
    isAvailable: () => true,
    supportsStreaming: () => false,
    generate: async () => ({ ok: true, text: 'المبيعات النهارده 250,000 جنيه وده رقم قياسي.' }),
  };
  const request = buildProviderRequest({ state: fresh(), deterministicAnswer: 'مبيعات النهارده 18,542 جنيه.', facts, mode: 'QUICK' });
  const outcome = await naturalizeAnswer({ provider: liar, request, facts, userText: '' });
  assert.equal(outcome.fallback, true);
  assert.equal(outcome.fallbackReason, 'invented_number');
  assert.equal(outcome.text, 'مبيعات النهارده 18,542 جنيه.');
});

test('§20 — a faithful provider rewording is accepted', async () => {
  const facts = [salesFact(18542)];
  const honest: CopilotConversationProviderPort = {
    id: 'honest',
    isAvailable: () => true,
    supportsStreaming: () => false,
    generate: async () => ({ ok: true, text: 'لحد دلوقتي المبيعات وصلت 18,542 جنيه.' }),
  };
  const request = buildProviderRequest({ state: fresh(), deterministicAnswer: 'مبيعات النهارده 18,542 جنيه.', facts, mode: 'QUICK' });
  const outcome = await naturalizeAnswer({ provider: honest, request, facts, userText: '' });
  assert.equal(outcome.fallback, false);
  assert.equal(outcome.providerId, 'honest');
  assert.ok(outcome.text.includes('18,542'));
});

test('§20 — model reasoning is never surfaced', () => {
  const facts = [salesFact(18542)];
  const result = sanitizeProviderText('<think>لازم أحسب الفرق</think> المبيعات 18,542 جنيه.', { facts, userText: '' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.text.includes('لازم أحسب'), false, 'reasoning must be stripped');
  assert.ok(result.text.includes('18,542'));
});

// ---------------------------------------------------------------------------------------------------
// §40 — provider failure matrix
// ---------------------------------------------------------------------------------------------------

test('§40 — every provider failure mode falls back to the verified answer', async () => {
  const facts = [salesFact(18542)];
  const deterministic = 'مبيعات النهارده 18,542 جنيه.';
  const request = buildProviderRequest({ state: fresh(), deterministicAnswer: deterministic, facts, mode: 'QUICK' });

  const make = (generate: CopilotConversationProviderPort['generate'], available = true): CopilotConversationProviderPort => ({
    id: 'p',
    isAvailable: () => available,
    supportsStreaming: () => false,
    generate,
  });

  const providers: Array<[string, CopilotConversationProviderPort, string]> = [
    ['unavailable', make(async () => ({ ok: true, text: 'x' }), false), 'unavailable'],
    ['timeout', make(async () => ({ ok: false, errorCode: 'timeout' })), 'timeout'],
    ['aborted', make(async () => ({ ok: false, errorCode: 'aborted' })), 'aborted'],
    ['throws', make(async () => { throw new Error('boom'); }), 'error'],
    ['malformed', make(async () => ({ nonsense: true }) as never), 'malformed'],
    ['non-string text', make(async () => ({ ok: true, text: 42 }) as never), 'malformed'],
    ['empty', make(async () => ({ ok: true, text: '   ' })), 'empty'],
  ];

  for (const [name, provider, reason] of providers) {
    const outcome = await naturalizeAnswer({ provider, request, facts, userText: '' });
    assert.equal(outcome.fallback, true, `${name} must fall back`);
    assert.equal(outcome.fallbackReason, reason, `${name} reason`);
    assert.equal(outcome.text, deterministic, `${name} must keep the verified answer`);
  }
});

test('§24 — a streaming provider renders progressively and its final text is still gated', async () => {
  const facts = [salesFact(18542)];
  const chunks: string[] = [];
  const streamer: CopilotConversationProviderPort = {
    id: 'stream',
    isAvailable: () => true,
    supportsStreaming: () => true,
    generate: async () => ({ ok: true, text: 'المبيعات 18,542 جنيه.' }),
    generateStream: async (_request, onChunk) => {
      onChunk('المبيعات ');
      onChunk('18,542 ');
      onChunk('جنيه.');
      return { ok: true, text: 'المبيعات 18,542 جنيه.' };
    },
  };
  const request = buildProviderRequest({ state: fresh(), deterministicAnswer: 'x 18,542', facts, mode: 'QUICK' });
  const outcome = await naturalizeAnswer({ provider: streamer, request, facts, userText: '', onChunk: (c) => chunks.push(c) });
  assert.equal(chunks.length, 3, 'chunks must be delivered progressively');
  assert.equal(outcome.fallback, false);
  assert.ok(outcome.text.includes('18,542'));
});

test('§25 — cancellation is carried to the provider through the request signal', () => {
  const controller = new AbortController();
  const request = buildProviderRequest({ state: fresh(), deterministicAnswer: 'x', facts: [], mode: 'QUICK', signal: controller.signal });
  assert.equal(request.signal?.aborted, false);
  controller.abort();
  assert.equal(request.signal?.aborted, true);
});

// ---------------------------------------------------------------------------------------------------
// §30 — audit
// ---------------------------------------------------------------------------------------------------

test('§30 — audit records the structured turn and never the prose or reasoning', () => {
  const trail = new CopilotConversationAuditTrail();
  const record = trail.record({
    sessionId: 's1',
    userId: 'u1',
    timestamp: NOW,
    turn: 3,
    inputMode: 'voice',
    resolvedIntent: 'sales_total',
    module: 'sales',
    entityKind: null,
    entityId: null,
    dateRangeKey: 'today',
    responseMode: 'QUICK',
    clarificationRequested: false,
    clarificationResolved: false,
    accessType: 'read_only',
    approvalRequired: false,
    providerUsed: null,
    providerFallback: true,
    providerFallbackReason: 'no_provider',
    factCount: 1,
  });
  assert.equal(record.authorizedByConversation, false, 'a conversation turn is never an authorization');
  assert.equal(trail.list().length, 1);

  const keys = Object.keys(record);
  for (const forbidden of ['text', 'prompt', 'reasoning', 'thoughts', 'secret', 'token', 'password']) {
    assert.equal(keys.includes(forbidden), false, `audit must not carry ${forbidden}`);
  }
});

// ---------------------------------------------------------------------------------------------------
// §42 — voice final transcript compatibility
// ---------------------------------------------------------------------------------------------------

test('§42 — a voice final transcript takes the exact same path as typed text', () => {
  const typed = say(fresh(), 'مبيعات النهارده كام؟', { inputMode: 'text' });
  const spoken = say(fresh(), 'مبيعات النهارده كام؟', { inputMode: 'voice' });
  assert.equal(typed.act, spoken.act);
  assert.equal(typed.outcome.kind, spoken.outcome.kind);
  if (typed.outcome.kind !== 'needs_facts' || spoken.outcome.kind !== 'needs_facts') throw new Error('expected fact requests');
  assert.deepEqual(typed.outcome.factRequest, spoken.outcome.factRequest, 'the resolved request must be identical');
  assert.equal(spoken.state.messages[0].inputMode, 'voice', 'only the input mode differs');
});
