# Phase 24 — Financial Control Console

## ما تم
- توسيع `AdminOverview` ليحمل:
  - `financialControlSnapshot`
  - `recentFinancialControlActions`
- إضافة قراءة مباشرة لآخر 20 عملية من `financial_control_actions` مع:
  - نوع العملية
  - القاعدة
  - الهدف
  - الحالة
  - المبلغ إن وجد
  - السبب
  - المنفذ
  - التوقيت
- ربط صفحة الإدارة بعرض واضح لآخر عمليات التحكم المالي بدل الاعتماد على اللوجات الخلفية فقط.

## الملفات المعدلة
- `app/shared/types/ipc.ts`
- `app/server/services/query.service.ts`
- `app/ui/modules/admin/AdminPage.tsx`

## النتيجة
- صار عند الإدارة Console فعلي لمراجعة:
  - reversals
  - reconciliations
  - adjustments
- مع snapshot مختصر وسجل حديث قابل للمراجعة السريعة.

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅
