# DAMAN POS — V7 Financial Control Hardening

هذه نسخة كاملة مدمجة فوق V6، وليست patch منفصل.

## الجديد

- Idempotency layer لمنع double replay / double execution.
- جدول `intelligence_execution_locks` عبر migration `050_financial_control_hardening.sql`.
- Replay lock أقوى مربوط بـ `approvalLogId` و action.
- منع استخدام نفس `reconciliationId` مرتين.
- إعادة محاولة replay مسموحة فقط لو محاولة سابقة فشلت، وممنوعة نهائيًا بعد الاكتمال.
- Anti-gaming signals إضافية:
  - rapid financial operation burst
  - repeated same entity amount pattern
  - persistent actor financial activity خلال 24 ساعة
- Performance signal للـ fast-path لو تعدى 10ms.

## اختبار سريع مطلوب

1. اعمل machine reconciliation تحتاج approval.
2. حاول تعتمد بنفس المستخدم: لازم يترفض.
3. اعتمد بمستخدم مختلف.
4. اضغط replay/اعتماد أكثر من مرة بسرعة: لازم التنفيذ المكرر يتمنع.
5. ارجع للـ Risk Dashboard وتأكد من ظهور signal أو lock عند التكرار.
