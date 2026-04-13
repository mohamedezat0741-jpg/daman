# المرحلة 19 — Posting Rule Definitions + Partner Ledger Coverage

## ما تم تنفيذه
- إضافة تعريفات declarative مركزية لقواعد الترحيل المالي داخل:
  - `app/server/services/financial-posting-rules.ts`
- تحويل `FinancialPostingService` لاستخدام rule definitions بدل تشفير القواعد يدويًا داخل كل method.
- توسيع `ledger-overview.ts` بإضافة **Partner Ledger Coverage** لقياس الاتساق بين:
  - بطاقات العملاء ودفتر العملاء
  - مبيعات الآجل ودفتر العملاء
  - سداد العملاء بين الدفتر المركزي ودفتر العملاء
  - بطاقات الموردين ودفتر الموردين
  - فواتير الشراء ودفتر الموردين
  - مدفوعات الشراء ودفتر الموردين
  - مرتجعات الموردين ودفتر الموردين
- إدخال هذه المقارنات إلى `financial-consistency.ts` كبنود وissues مركزية.
- إظهار `partnerLedgerCoverage` في `finance-overview.ts` وملخصات التقارير.

## النتيجة
- قواعد الترحيل المالي لم تعد موزعة بصورة عشوائية داخل service واحدة.
- صار توسيع الترحيل لعملية جديدة أقل خطورة وأكثر وضوحًا.
- مراجعة الاتساق المركزي لم تعد تراقب الخزن/المحافظ فقط، بل صارت تراقب أيضًا دفاتر العملاء والموردين ضمن نفس النموذج.

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅
