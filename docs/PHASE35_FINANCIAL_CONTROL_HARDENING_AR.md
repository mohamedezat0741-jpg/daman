# Phase 35 — Financial Control Hardening

تم تحويل طبقة Intelligence من approval/replay فقط إلى طبقة تحكم مالي أقوى:

- Idempotency locks لمنع تشغيل نفس replay أو execution مرتين.
- Execution lock واضح على `approvalLogId` و `reconciliationId`.
- حماية ضد double approval / double replay / double reconciliation insert.
- Correlation إضافي بين المستخدم والماكينة والخزنة والجلسة خلال نافذة زمنية قصيرة.
- Anti-gaming signals لاكتشاف تقسيم العمليات والحركة السريعة حول التسويات والتحويلات.
- Performance guard يحافظ على fast-path ولا يحول checkout إلى تحليل ثقيل.

الهدف: أي عملية مالية خطرة تمر الآن من ثلاث مراحل منفصلة:

1. Pre-execution enforcement
2. Manual strict approval
3. Idempotent replay with lock
