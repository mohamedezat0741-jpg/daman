# Phase 31 — Pre-Execution Intelligence Enforcement

ده مش UI ولا dashboard. ده ربط فعلي قبل التنفيذ.

## ماذا يضيف؟

- حقن `SystemEvent` قبل عمليات البيع/المرتجعات/المصروفات/الكاشبوكس.
- `intelligenceRuntimeService.enforce(...)` يمنع التنفيذ قبل دخول الخدمة الأصلية.
- أي قرار `block` أو `approval_required` يتم تسجيله في `intelligence_logs` مع `approvalLogId`.
- الأحداث الأقل خطورة تسجل async حتى لا تبطئ checkout.

## نقاط الربط الحالية

- `sales:create`
- `returns:create`
- `expenses:create`
- `cashbox:transfer-to-main`
- `cashbox:reconcile`
- `drawer:close`

## الصراحة

الدمج على IPC جيد كبداية لأنه لا يكسر constructors ولا services القديمة. لكنه ليس النهاية. المرحلة الأقوى بعدها: نقل enforce من IPC إلى service boundary نفسها، لأن أي call داخلي يتخطى IPC لن يتم منعه.

## التطبيق

انسخ الملفات فوق المشروع. لو عندك مسار المشروع يبدأ بـ `app/` استخدم ملفات `app/*`. لو المشروع يبدأ مباشرة بـ `server/` و `electron/` استخدم ملفات الجذر.
