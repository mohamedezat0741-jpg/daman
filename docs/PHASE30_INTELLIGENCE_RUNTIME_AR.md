# Phase 30 — Intelligence Runtime + Caching + Performance

## الحكم الصريح
الـ Fraud Detection السابق كان مفيدًا كـ flagging layer، لكنه ليس Intelligence Runtime. السبب: يعتمد على DB queries وقواعد منفصلة بعد الحدث، ولا يملك event contract موحد ولا memory سريعة ولا fast path مضمون.

## ما تم إضافته

### 1. SystemEvent Contract
ملف:
- `app/server/services/intelligence-runtime.service.ts`

العقد الموحد:
- `type`
- `source`
- `actorUserId`
- `sessionId`
- `cashboxId`
- `machineId`
- `entityType/entityId`
- `amount`
- `payload`
- `replay`

### 2. Fast Runtime
- `evaluate(event)` يعمل على in-memory sliding windows.
- لا يعتمد على DB في fast-path.
- `emit(event)` يقرر سريعًا، ثم يخزن async للقرارات العادية.
- `block / approval_required` يتم تخزينهم فورًا.

### 3. Caches
- byActor
- byEntity
- byCashbox
- byMachine
- bySession

مدة النافذة الحالية: 15 دقيقة.

### 4. Correlation Rules
- high_actor_activity_window
- repeated_entity_activity_window
- high_value_event
- actor_cross_system_correlation
- possible_split_small_adjustments
- reconciliation_followed_by_transfer_same_actor
- manual_or_override_event
- cashbox_hot_window
- machine_hot_window

### 5. Storage
Migration:
- `app/server/db/migrations/048_intelligence_runtime.sql`

Table:
- `intelligence_logs`

### 6. IPC Integration
Handlers:
- `intelligence:logs`
- `intelligence:approve`
- `intelligence:reject`

Permissions:
- view: `fraud_risk.view`
- resolve: `fraud_risk.resolve`

### 7. Fraud Bridge
`FraudDetectionService` أصبح يرسل events إلى Intelligence Runtime عند إنشاء/تحديث flags.

## المهم
هذه ليست نهاية المرحلة. هذه أول طبقة صحيحة. الخطوة التالية لازم تكون حقن `SystemEvent` قبل تنفيذ العمليات الحساسة داخل:
- sales create
- returns create
- expenses create
- cashbox transfer/reconcile
- service machine reconciliation
- wallet transfer

بدون الحقن قبل التنفيذ، النظام سيظل يكتشف بعد حدوث الضرر في بعض المسارات.
