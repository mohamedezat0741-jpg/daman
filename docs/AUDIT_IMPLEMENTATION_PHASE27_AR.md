# Phase 27 — Explicit Correlation IDs

## الهدف
إيقاف الربط الاستدلالي فقط بين سجل التدقيق والدفتر المالي وسجل التحكم المالي، وإضافة `correlationId` صريح يمكن تتبعه عبر نفس الـ workflow.

## ما تم
- إضافة migration جديدة `017_explicit_correlation_ids.sql` لإضافة عمود `correlation_id` إلى:
  - `audit_logs`
  - `financial_ledger_entries`
  - `financial_control_actions`
  - `financial_adjustments`
- إضافة helper مركزي:
  - `app/server/services/correlation-context.ts`
- تمرير `correlationId` صريح في:
  - `FinancialControlService`
  - `FinancialAdjustmentService`
  - `AuditService` / `AuditRepository`
  - `FinancialLedgerService`
- دعم تمرير الـ correlation في:
  - عكس تحويلات المحافظ
  - عكس حركات ماكينات الخدمات
- تحديث Query/Admin drilldown لعرض `correlationId` وربط Audit rows به مباشرة.

## النتيجة
- صار التتبع المالي والرقابي يعتمد على معرف صريح بدل الاعتماد فقط على `entity_type/entity_id` و `metadata`.
- شاشة الإدارة تعرض `Correlation ID` في تفاصيل العملية وفي صفوف الـ audit المرتبطة.

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅
