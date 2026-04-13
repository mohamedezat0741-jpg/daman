# Phase 22 — Correction Workflows / Adjustment Engine

في هذه المرحلة تم إدخال نواة **تصحيحات مالية مركزية** بدل الاكتفاء بالعكس والتسويات الجزئية.

## ما تم إضافته
- Migration جديدة:
  - `016_financial_adjustments.sql`
- خدمة جديدة:
  - `app/server/services/financial-adjustment.service.ts`
- توسيع سجل التحكم المالي ليشمل:
  - `adjustment`
- توسيع snapshots المالية لعرض:
  - عدد التصحيحات المنفذة
  - إجمالي مبالغ التصحيح

## ماذا تدعم المرحلة
### 1) Treasury Adjustments
تصحيحات مباشرة على:
- الخزن
- المحافظ

مع:
- قيد تشغيلي محفوظ في `financial_adjustments`
- حركة دفتر مركزي في `financial_ledger_entries`
- log مركزي في `financial_control_actions`
- audit entry

### 2) Partner Balance Adjustments
تصحيحات مباشرة على:
- أرصدة العملاء
- أرصدة الموردين

مع:
- حفظ القيد في `financial_adjustments`
- تحديث ledger الطرفي (`customer_ledgers` / `supplier_ledgers`)
- log مركزي
- audit entry

## الملاحظة المعمارية
هذه المرحلة لا تزال **engine-level foundation**، وليست UI workflow كاملة بعد.
الخطوة التالية المنطقية هي ربط هذه المحركات بـ IPC/واجهات الإدارة مع صلاحيات واضحة وقوالب تصحيح جاهزة.
