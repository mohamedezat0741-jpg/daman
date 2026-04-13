# Phase 26 — Cross-Audit Correlation

## الهدف
ربط عمليات Financial Control بسجل التدقيق العام بشكل مباشر داخل شاشة الإدارة، حتى لا يظل التدقيق وسجل التحكم المالي منفصلين عمليًا.

## ما تم
- توسيع `FinancialControlActionDetail` ليشمل `relatedAuditLogs`.
- إضافة استعلام correlation داخل `QueryService.getFinancialControlActionDetails` يعتمد على:
  - نفس `entity_type/entity_id`
  - ومعرف عملية التحكم المالي داخل metadata
  - والمرجع الهدف عند توفره
- عرض قائمة audit المرتبطة داخل drilldown في `AdminPage`.

## النتيجة
- يمكن الآن رؤية التقاطع بين عملية العكس/التصحيح وبين أحداث audit المرتبطة بها من نفس واجهة الإدارة.
- هذا يقلل العمى التشغيلي أثناء التحقيق في الأخطاء أو المراجعات المالية.

## التحقق
- lint ✅
- build ✅
- smoke ✅
- regression ✅
